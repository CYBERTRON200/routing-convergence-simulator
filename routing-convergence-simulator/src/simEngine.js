// Deterministic, snapshot-friendly OSPF and RIP teaching simulator.
export const INITIAL_NODES = [
  { id: 'R1', x: 120, y: 130 }, { id: 'R2', x: 390, y: 75 },
  { id: 'R3', x: 670, y: 150 }, { id: 'R4', x: 500, y: 370 },
  { id: 'R5', x: 190, y: 370 }
];
export const INITIAL_EDGES = [
  { id: 'e1', source: 'R1', target: 'R2', weight: 2, up: true },
  { id: 'e2', source: 'R2', target: 'R3', weight: 3, up: true },
  { id: 'e3', source: 'R3', target: 'R4', weight: 2, up: true },
  { id: 'e4', source: 'R4', target: 'R5', weight: 4, up: true },
  { id: 'e5', source: 'R5', target: 'R1', weight: 2, up: true },
  { id: 'e6', source: 'R1', target: 'R3', weight: 7, up: true },
  { id: 'e7', source: 'R2', target: 'R4', weight: 5, up: true },
  { id: 'e8', source: 'R2', target: 'R5', weight: 6, up: true }
];
const clone = x => JSON.parse(JSON.stringify(x));
const log = (s, message, type='info') => s.events.unshift({ id: `${s.tick}-${s.events.length}-${Math.random().toString(36).slice(2,7)}`, tick:s.tick, message, type });
const neighbors = (s, id) => s.edges.filter(e=>e.up && (e.source===id || e.target===id)).map(e=>({ id:e.source===id?e.target:e.source, weight:e.weight, edge:e.id }));
function makeBase(mode='OSPF') {
  const nodes=clone(INITIAL_NODES), edges=clone(INITIAL_EDGES);
  const s={ mode, nodes, edges, tick:0, messages:0, events:[], packets:[], selected:'R1', options:{splitHorizon:true,poisonReverse:false}, ospf:{seq:1,lsdb:{},routes:{}}, rip:{vectors:{},routes:{}}, convergedAt:null, lastChanged:[] };
  nodes.forEach(n=>{ s.ospf.lsdb[n.id]={[n.id]:{seq:1,neighbors:neighbors(s,n.id).map(x=>({id:x.id,weight:x.weight})),hops:0}}; s.rip.vectors[n.id]={[n.id]:{cost:0,nextHop:'—',changed:false}}; });
  log(s,`Initialized ${nodes.length}-router weighted mesh.`, 'success');
  return s;
}
function graphFromLSDB(db) {
  const g={}; Object.keys(db).forEach(origin=>g[origin]=new Map());
  Object.values(db).forEach(entries=>Object.entries(entries).forEach(([origin,lsa])=>{
    if(!g[origin]) g[origin]=new Map();
    (lsa.neighbors||[]).forEach(n=>{ if(!g[origin].has(n.id)||n.weight<g[origin].get(n.id)) g[origin].set(n.id,n.weight); });
  }));
  return g;
}
function dijkstra(start, db) {
  const graph=graphFromLSDB(db), dist={}, prev={}, visited=new Set();
  Object.keys(graph).forEach(n=>dist[n]=Infinity); dist[start]=0;
  while(visited.size<Object.keys(graph).length){
    let u=null; Object.keys(dist).forEach(n=>{if(!visited.has(n)&&(u===null||dist[n]<dist[u]))u=n;});
    if(u===null||dist[u]===Infinity) break; visited.add(u);
    (graph[u]||new Map()).forEach((w,v)=>{if(dist[u]+w<dist[v]){dist[v]=dist[u]+w;prev[v]=u;}});
  }
  return Object.fromEntries(Object.keys(dist).map(dest=>{
    if(dest===start||!Number.isFinite(dist[dest])) return [dest,{cost:dest===start?0:Infinity,nextHop:dest===start?'—':'—',status:dest===start?'LOCAL':'UNREACHABLE'}];
    let hop=dest; while(prev[hop]&&prev[hop]!==start) hop=prev[hop];
    return [dest,{cost:dist[dest],nextHop:prev[hop]===start?hop:hop,status:'ACTIVE'}];
  }));
}
function refreshLSAs(s) {
  s.ospf.seq++;
  s.nodes.forEach(n=>{s.ospf.lsdb[n.id][n.id]={seq:s.ospf.seq,neighbors:neighbors(s,n.id).map(x=>({id:x.id,weight:x.weight})),hops:0};});
}
function stepOSPF(s) {
  // Each tick forwards every known LSA by one active hop; only newer copies replace entries.
  const before=clone(s.ospf.lsdb), updates=[];
  s.nodes.forEach(node=>{
    neighbors(s,node.id).forEach(nb=>{
      Object.entries(before[node.id]||{}).forEach(([origin,lsa])=>{
        const old=s.ospf.lsdb[nb.id]?.[origin];
        if(!old||lsa.seq>old.seq){
          s.ospf.lsdb[nb.id][origin]={...clone(lsa),hops:(lsa.hops||0)+1};
          updates.push({from:node.id,to:nb.id,origin});
        }
      });
    });
  });
  updates.forEach(u=>{s.messages++;s.packets.push({id:`p${s.tick}-${s.packets.length}`,from:u.from,to:u.to,kind:'ospf',progress:0});log(s,`LSA ${u.origin} flooded ${u.from} → ${u.to}.`,'packet');});
  s.nodes.forEach(n=>{s.ospf.routes[n.id]=dijkstra(n.id,s.ospf.lsdb[n.id]||{});log(s,`${n.id} recalculated its SPF routing tree.`,'route');});
  if(updates.length) log(s,`OSPF processed ${updates.length} new LSA delivery${updates.length===1?'':'ies'}.`,'route');
  return updates.length;
}
function stepRIP(s) {
  const previous=clone(s.rip.vectors), next=clone(previous), packets=[];
  s.nodes.forEach(node=>{
    neighbors(s,node.id).forEach(nb=>{
      const advertised=previous[node.id]||{};
      packets.push({from:node.id,to:nb.id}); s.messages++;
      Object.entries(advertised).forEach(([dest,route])=>{
        if(dest===nb.id) return;
        let adv=route.cost;
        if(s.options.poisonReverse && route.nextHop===nb.id) adv=16;
        else if(s.options.splitHorizon && route.nextHop===nb.id) return;
        const candidate=Math.min(16,nb.weight+adv);
        const current=next[nb.id][dest];
        if(!current||candidate<current.cost||(current.nextHop===node.id&&candidate!==current.cost)){
          next[nb.id][dest]={cost:candidate,nextHop:candidate>=16?'—':node.id,changed:true};
        }
      });
    });
  });
  s.rip.vectors=next;
  packets.forEach(p=>{s.packets.push({id:`p${s.tick}-${s.packets.length}`,from:p.from,to:p.to,kind:'rip',progress:0});log(s,`Distance vector ${p.from} → ${p.to} exchanged.`,'packet');});
  s.nodes.forEach(n=>{
    const routes={}; Object.entries(next[n.id]||{}).forEach(([dest,r])=>routes[dest]={cost:r.cost>=16?Infinity:r.cost,nextHop:r.nextHop,status:r.cost>=16?'UNREACHABLE':'ACTIVE'});
    s.rip.routes[n.id]=routes;log(s,`${n.id} recalculated its distance-vector routing table.`,'route');
  });
  const changed=JSON.stringify(previous)!==JSON.stringify(next);
  if(changed) log(s,'RIP route vectors changed; forwarding tables updated.','route');
  return changed?1:0;
}
export function createSimulation(mode='OSPF') { return makeBase(mode); }
export function cloneState(s) { return clone(s); }
export function setMode(s,mode){const n=makeBase(mode); n.nodes=clone(s.nodes);n.edges=clone(s.edges);n.selected=s.selected;n.options=clone(s.options);n.tick=s.tick; if(mode==='OSPF'){n.ospf.lsdb={};n.nodes.forEach(node=>{n.ospf.lsdb[node.id]={[node.id]:{seq:1,neighbors:neighbors(n,node.id).map(x=>({id:x.id,weight:x.weight})),hops:0}};});}else{n.rip.vectors={};n.nodes.forEach(node=>{n.rip.vectors[node.id]={[node.id]:{cost:0,nextHop:'—',changed:false}};});} log(n,`Switched protocol to ${mode}.`,'success');return n;}
export function toggleEdge(s,id){const e=s.edges.find(x=>x.id===id);if(!e)return s;e.up=!e.up;log(s,`${e.source} ↔ ${e.target} link ${e.up?'restored':'failed'}.`,'failure');if(s.mode==='OSPF')refreshLSAs(s);else{ s.rip.vectors=Object.fromEntries(s.nodes.map(n=>[n.id,{[n.id]:{cost:0,nextHop:'—',changed:false}}])); log(s,'RIP triggered update queued after topology change.','route');}return s;}
export function toggleNode(s,id){const n=s.nodes.find(x=>x.id===id);if(!n)return s;n.up=n.up===false; s.edges.filter(e=>e.source===id||e.target===id).forEach(e=>e.up=n.up);log(s,`${id} ${n.up?'recovered':'taken offline'}; adjacent links updated.`,'failure');if(s.mode==='OSPF')refreshLSAs(s);else s.rip.vectors=Object.fromEntries(s.nodes.map(x=>[x.id,{[x.id]:{cost:0,nextHop:'—',changed:false}}]));return s;}
export function addRouter(s,connectedTo,weight){const id=`R${Math.max(0,...s.nodes.map(n=>Number(n.id.slice(1))||0))+1}`;const parent=s.nodes.find(n=>n.id===connectedTo)||s.nodes[0];s.nodes.push({id,x:parent.x+80,y:parent.y+90});s.edges.push({id:`e${Date.now()}`,source:parent.id,target:id,weight:Math.max(1,Number(weight)||1),up:true});if(s.mode==='OSPF'){s.ospf.lsdb[id]={[id]:{seq:++s.ospf.seq,neighbors:[{id:parent.id,weight:Number(weight)||1}],hops:0}};refreshLSAs(s);}else{s.rip.vectors[id]={[id]:{cost:0,nextHop:'—',changed:false}};Object.keys(s.rip.vectors).forEach(k=>s.rip.vectors[k][id]={cost:16,nextHop:'—',changed:true});}log(s,`${id} added and connected to ${parent.id} (cost ${weight}).`,'success');return id;}
export function stepSimulation(input){const s=clone(input);s.tick++;s.packets=[];const changed=s.mode==='OSPF'?stepOSPF(s):stepRIP(s);s.lastChanged=changed?[s.tick]:[];if(changed===0&&s.convergedAt===null){s.convergedAt=s.tick;log(s,`${s.mode} network converged at tick ${s.tick}.`,'success');}else if(changed>0)s.convergedAt=null;s.packets=s.packets.map(p=>({...p,progress:1}));return s;}
export function routingTable(s,id){return (s.mode==='OSPF'?s.ospf.routes:s.rip.routes)[id]||{};}
export function shortestPathEdges(s,id){const routes=routingTable(s,id),out=new Set();Object.entries(routes).forEach(([dest,r])=>{if(dest===id||!Number.isFinite(r.cost)||!r.nextHop||r.nextHop==='—')return;let at=id;const seen=new Set([id]);for(let guard=0;guard<s.nodes.length;guard++){const hop=routingTable(s,at)[dest]?.nextHop;if(!hop||hop==='—'||seen.has(hop))break;const edge=s.edges.find(e=>e.up&&((e.source===at&&e.target===hop)||(e.source===hop&&e.target===at)));if(!edge)break;out.add(edge.id);if(hop===dest)break;seen.add(hop);at=hop;}});return out;}
export function isConverged(s){return s.convergedAt!==null;}
