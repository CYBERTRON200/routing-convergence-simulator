import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CytoscapeComponent from 'react-cytoscapejs';
import { Activity, ArrowDown, ArrowUp, CircleHelp, GitBranch, Network, Pause, Play, Plus, RotateCcw, SkipBack, SkipForward, Wifi, X } from 'lucide-react';
import { createSimulation, cloneState, stepSimulation, setMode, toggleEdge, toggleNode, addRouter, routingTable, shortestPathEdges, isConverged } from './simEngine.js';

const fmt = v => Number.isFinite(v) ? v : '∞';
const styles = [
  { selector:'node', style:{ 'background-color':'#202b43','border-width':2,'border-color':'#5b6c8c','label':'data(id)','color':'#f2f6ff','font-size':13,'font-weight':700,'text-valign':'center','text-halign':'center','width':48,'height':48,'text-outline-width':0 } },
  { selector:'node:selected', style:{ 'background-color':'#234d50','border-color':'#4ee0b4','border-width':4,'width':54,'height':54 } },
  { selector:'node.offline', style:{ 'background-color':'#3a202b','border-color':'#f06b79','border-style':'dashed','opacity':.65 } },
  { selector:'edge', style:{ 'width':2.5,'line-color':'#52617c','target-arrow-shape':'none','curve-style':'bezier','label':'data(label)','font-size':11,'color':'#aebbd1','text-background-color':'#10182a','text-background-opacity':1,'text-background-padding':3 } },
  { selector:'edge.spt', style:{ 'line-color':'#42d6a4','width':5,'z-index':5 } },
  { selector:'edge.down', style:{ 'line-color':'#ed6577','line-style':'dashed','width':3,'opacity':.9 } },
  { selector:'edge.packet-ospf', style:{ 'line-color':'#60a5fa','width':5,'opacity':.95 } },
  { selector:'edge.packet-rip', style:{ 'line-color':'#fb9b4b','width':5,'opacity':.95 } },
  { selector:'node.packet-ospf-dot', style:{ 'width':12,'height':12,'background-color':'#60a5fa','border-width':2,'border-color':'#dbeafe','label':'','z-index':20 } },
  { selector:'node.packet-rip-dot', style:{ 'width':12,'height':12,'background-color':'#fb9b4b','border-width':2,'border-color':'#ffedd5','label':'','z-index':20 } }
];

export default function App(){
  const [sim,setSim]=useState(()=>createSimulation('OSPF'));
  const [history,setHistory]=useState(()=>[createSimulation('OSPF')]);
  const [cursor,setCursor]=useState(0);
  const [playing,setPlaying]=useState(false);
  const [showAdd,setShowAdd]=useState(false);
  const [newWeight,setNewWeight]=useState(2);
  const [connectTo,setConnectTo]=useState('R1');
  const cyRef=useRef(null);
  const current=history[cursor]||sim;
  const selected=current.selected;
  const routeData=routingTable(current,selected);
  const spt=useMemo(()=>shortestPathEdges(current,selected),[current,selected]);

  const commit=(next)=>{const snapshot=cloneState(next);setHistory(h=>[...h.slice(0,cursor+1),snapshot]);setCursor(c=>c+1);setSim(snapshot);};
  const step=useCallback(()=>{setPlaying(false);const next=stepSimulation(current);commit(next);},[current,cursor]);
  const back=()=>{setPlaying(false);if(cursor>0){setCursor(cursor-1);setSim(history[cursor-1]);}};
  const reset=()=>{setPlaying(false);const fresh=setMode(current,current.mode);fresh.tick=0;fresh.messages=0;fresh.events=[];fresh.packets=[];fresh.convergedAt=null;fresh.lastChanged=[];setHistory([fresh]);setCursor(0);setSim(fresh);};
  const changeMode=(mode)=>{setPlaying(false);const next=setMode(current,mode);setHistory([next]);setCursor(0);setSim(next);};
  const mutate=(fn,...args)=>{const next=cloneState(current);fn(next,...args);commit(next);};
  const selectNode=(id)=>{const next=cloneState(current);next.selected=id;setSim(next);setHistory(h=>h.map((v,i)=>i===cursor?next:v));};
  const handlersRef=useRef({});
  handlersRef.current={selectNode,mutate};

  useEffect(()=>{if(!playing)return;const timer=setInterval(()=>{setHistory(h=>{const base=h[cursor]||current;const next=stepSimulation(base);const trimmed=h.slice(0,cursor+1);trimmed.push(next);setCursor(cursor+1);setSim(next);if(next.convergedAt!==null&&next.tick>next.convergedAt+1)setPlaying(false);return trimmed;});},1100);return()=>clearInterval(timer);},[playing,cursor]);

  const elements=useMemo(()=>[
    ...current.nodes.map(n=>({data:{id:n.id},position:{x:n.x,y:n.y},classes:n.up===false?'offline':''})),
    ...current.edges.map(e=>({data:{id:e.id,source:e.source,target:e.target,label:String(e.weight)},classes:[!e.up?'down':'',spt.has(e.id)?'spt':'',current.packets.some(p=>p.from&&p.to&&((p.from===e.source&&p.to===e.target)||(p.from===e.target&&p.to===e.source)))?(current.mode==='OSPF'?'packet-ospf':'packet-rip'):''].filter(Boolean).join(' ')})),
    ...current.packets.map((p,i)=>{const a=current.nodes.find(n=>n.id===p.from),b=current.nodes.find(n=>n.id===p.to);return a&&b?{data:{id:`packet-${i}`},position:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},classes:p.kind==='ospf'?'packet-ospf-dot':'packet-rip-dot'}:null;}).filter(Boolean)
  ],[current,spt]);
  const onCy=(cy)=>{if(cyRef.current===cy)return;cyRef.current=cy;cy.on('tap','node',evt=>handlersRef.current.selectNode(evt.target.id()));cy.on('tap','edge',evt=>{const id=evt.target.id();handlersRef.current.mutate(toggleEdge,id);});};
  const addNew=()=>{const next=cloneState(current);const id=addRouter(next,connectTo,newWeight);next.selected=id;commit(next);setShowAdd(false);};
  const lsdb=current.ospf.lsdb[selected]||{};

  return <div className="app-shell">
    <header className="topbar"><div className="brand"><div className="brand-mark"><Network size={19}/></div><div><div className="brand-name">ROUTELAB <span>SIMULATOR</span></div><div className="brand-sub">NETWORK PROTOCOLS / CONVERGENCE LAB</div></div></div><div className="top-meta"><span className="live-dot"/> LOCAL SIMULATION <span className="version">v1.0</span></div></header>
    <main className="workspace">
      <section className="intro"><div><div className="eyebrow"><span/> ROUTING & CONVERGENCE</div><h1>See how networks <em>find their way.</em></h1><p>Build a topology, introduce failures, and watch routing protocols converge one tick at a time.</p></div><div className="protocol-switch"><button className={current.mode==='OSPF'?'active':''} onClick={()=>changeMode('OSPF')}><GitBranch size={15}/> OSPF <small>LINK STATE</small></button><button className={current.mode==='RIP'?'active':''} onClick={()=>changeMode('RIP')}><Activity size={15}/> RIP <small>DISTANCE VECTOR</small></button></div></section>
      <section className="metrics-grid"><Metric icon={<Activity size={16}/>} label="CURRENT TICK" value={current.tick.toString().padStart(2,'0')} sub="Simulation clock"/><Metric icon={<Wifi size={16}/>} label="TICKS TO CONVERGE" value={current.convergedAt===null?'—':current.convergedAt} sub={isConverged(current)?'Stable routing state':'Awaiting stability'} good={isConverged(current)}/><Metric icon={<GitBranch size={16}/>} label="CONTROL MESSAGES" value={current.messages.toString().padStart(3,'0')} sub="Protocol packets sent"/><Metric icon={<Network size={16}/>} label="NETWORK STATUS" value={isConverged(current)?'STABLE':'ACTIVE'} sub={`${current.nodes.length} routers · ${current.edges.filter(e=>e.up).length} active links`} good={isConverged(current)}/></section>
      <div className="main-grid">
        <section className="panel topology-panel"><div className="panel-head"><div><div className="panel-kicker">01 / TOPOLOGY</div><h2>Network map</h2></div><div className="head-actions"><span className="hint"><span className="legend-dot green"/> SPT <span className="legend-dot red"/> DOWN</span><button className="icon-button" title="Add router" onClick={()=>setShowAdd(true)}><Plus size={17}/></button></div></div>
          <div className="graph-wrap"><CytoscapeComponent elements={elements} stylesheet={styles} layout={{name:'preset',fit:true,padding:45}} cy={onCy} style={{width:'100%',height:'100%'}} minZoom={.5} maxZoom={2}/><div className="graph-overlay"><span className="pulse"/> LIVE TOPOLOGY</div><div className="graph-help">Select a router or link to inspect / toggle status</div></div>
          <div className="topology-footer"><div className="selected-chip"><span className="router-mini">{selected}</span><div><b>{selected}</b><small>SELECTED ROUTER</small></div></div><div className="footer-actions"><button className="text-button" onClick={()=>mutate(toggleNode,selected)}><X size={14}/> {current.nodes.find(n=>n.id===selected)?.up===false?'Restore router':'Disable router'}</button><button className="text-button" onClick={()=>setShowAdd(true)}><Plus size={14}/> Add router</button></div></div>
        </section>
        <section className="panel inspector-panel"><div className="panel-head"><div><div className="panel-kicker">02 / ROUTING INSPECTOR</div><h2>Router details <span className="router-tag">{selected}</span></h2></div><span className="status-pill"><i/> {current.nodes.find(n=>n.id===selected)?.up===false?'OFFLINE':'ONLINE'}</span></div>
          <div className="table-title">ROUTING TABLE <span>{Object.keys(routeData).length} DESTINATIONS</span></div>
          <div className="table-scroll"><table><thead><tr><th>DESTINATION</th><th>NEXT HOP</th><th>COST</th><th>STATUS</th></tr></thead><tbody>{Object.entries(routeData).sort(([a],[b])=>a.localeCompare(b,undefined,{numeric:true})).map(([dest,r])=><tr key={dest}><td><b className="dest-dot">●</b> {dest}</td><td>{r.nextHop}</td><td className="cost">{fmt(r.cost)}</td><td><span className={`route-status ${r.status==='ACTIVE'||r.status==='LOCAL'?'ok':'bad'}`}>{r.status}</span></td></tr>)}</tbody></table>{!Object.keys(routeData).length&&<div className="empty-state">Run a simulation tick to calculate routes.</div>}</div>
          {current.mode==='OSPF'?<><div className="table-title lsdb-title">LINK-STATE DATABASE <span>{Object.keys(lsdb).length} LSAs RECEIVED</span></div><div className="lsdb-list">{Object.entries(lsdb).sort(([a],[b])=>a.localeCompare(b,undefined,{numeric:true})).map(([origin,lsa])=><div className="lsa-row" key={origin}><div className="lsa-icon">LSA</div><div className="lsa-main"><b>{origin}</b><small>Neighbors: {lsa.neighbors.map(n=>`${n.id} (${n.weight})`).join(', ')||'None'}</small></div><span className="seq">SEQ {lsa.seq}</span></div>)}{!Object.keys(lsdb).length&&<div className="empty-state">No LSAs received yet.</div>}</div></>:<div className="rip-options"><div className="table-title">LOOP PREVENTION <span>RIP OPTIONS</span></div><label className="check-row"><input type="checkbox" checked={current.options.splitHorizon} onChange={e=>mutate((s,v)=>{s.options.splitHorizon=v;},e.target.checked)}/><span><b>Split Horizon</b><small>Do not advertise a route back on the interface it was learned from.</small></span></label><label className="check-row"><input type="checkbox" checked={current.options.poisonReverse} onChange={e=>mutate((s,v)=>{s.options.poisonReverse=v;},e.target.checked)}/><span><b>Poison Reverse</b><small>Advertise learned routes back with metric 16 (infinity).</small></span></label><div className="rip-note">RIP uses hop-count metrics. A metric of <b>16</b> means unreachable.</div></div>}
        </section>
      </div>
      <div className="lower-grid"><section className="panel controls-panel"><div className="panel-head"><div><div className="panel-kicker">03 / SIMULATION CONTROLS</div><h2>Playback</h2></div><span className="tick-badge">TICK {current.tick}</span></div><div className="transport"><button className="transport-btn" onClick={back} disabled={cursor===0}><SkipBack size={17}/><span>STEP BACK</span></button><button className="play-btn" onClick={()=>setPlaying(p=>!p)}>{playing?<Pause size={17}/>:<Play size={17} fill="currentColor"/>}<span>{playing?'PAUSE':'PLAY'}</span></button><button className="transport-btn" onClick={step}><SkipForward size={17}/><span>STEP +1</span></button><button className="reset-btn" onClick={reset}><RotateCcw size={15}/> RESET</button></div><div className="timeline"><div className="timeline-label"><span>HISTORY SCRUBBER</span><b>{cursor+1} / {history.length}</b></div><input type="range" min="0" max={Math.max(0,history.length-1)} value={cursor} onChange={e=>{setPlaying(false);const i=Number(e.target.value);setCursor(i);setSim(history[i]);}}/></div><div className="control-note"><CircleHelp size={14}/> Each tick advances protocol exchanges and route calculations. Use history to compare earlier states.</div></section>
        <section className="panel log-panel"><div className="panel-head"><div><div className="panel-kicker">04 / EVENT STREAM</div><h2>Simulation log</h2></div><span className="log-count">{current.events.length} EVENTS</span></div><div className="event-list">{current.events.slice(0,40).map((event,i)=><div className="event-row" key={event.id}><span className={`event-icon ${event.type}`}><i/></span><span className="event-tick">T{event.tick.toString().padStart(2,'0')}</span><span className="event-message">{event.message}</span></div>)}</div></section></div>
      <footer className="footer"><span>ROUTELAB <b>EDUCATIONAL SIMULATION</b></span><span>OSPF · DIJKSTRA &nbsp; / &nbsp; RIP · DISTANCE VECTOR</span></footer>
    </main>
    {showAdd&&<div className="modal-backdrop" onClick={()=>setShowAdd(false)}><div className="modal" onClick={e=>e.stopPropagation()}><div className="modal-head"><div><div className="panel-kicker">TOPOLOGY EDITOR</div><h2>Add a router</h2></div><button className="icon-button" onClick={()=>setShowAdd(false)}><X size={17}/></button></div><p>A new router will be connected to one existing router with a bidirectional link.</p><label>CONNECT TO<select value={connectTo} onChange={e=>setConnectTo(e.target.value)}>{current.nodes.map(n=><option key={n.id}>{n.id}</option>)}</select></label><label>LINK WEIGHT <input type="number" min="1" max="15" value={newWeight} onChange={e=>setNewWeight(e.target.value)}/></label><button className="modal-submit" onClick={addNew}> <Plus size={16}/> CREATE ROUTER</button></div></div>}
  </div>;
}
function Metric({icon,label,value,sub,good}){return <div className="metric-card"><div className="metric-top"><span>{icon}</span><small>{label}</small></div><div className={`metric-value ${good?'good':''}`}>{value}</div><div className="metric-sub">{sub}</div></div>}
