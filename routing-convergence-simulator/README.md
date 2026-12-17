# RouteLab — Routing & Convergence Simulator

An interactive React + Vite + Cytoscape.js teaching simulator for OSPF (link-state / Dijkstra) and RIP (distance-vector / Bellman-Ford-style iterative updates). All simulation state lives in the browser; there is no backend or API key.

## Run locally

```bash
npm install
npm run dev
```

Open the URL printed by Vite (normally `http://localhost:5173`).

## Run in GitHub Codespaces

1. Create a new GitHub repository (for example, `routing-convergence-simulator`).
2. Upload/push the contents of this project folder to the repository. The `package.json` must be in the repository root.
3. On GitHub, open the repository and choose **Code → Codespaces → Create codespace on main**.
4. Codespaces detects `.devcontainer/devcontainer.json` and runs `npm install` after the container is created. If it does not, open the Codespaces terminal and run `npm install`.
5. Start the app:

   ```bash
   npm run dev
   ```

6. When Codespaces prompts about port **5173**, choose **Open in Browser**. The Vite server is configured to bind to `0.0.0.0`, so the forwarded port can reach it.

If you already have a Codespace open, put these files in its workspace root, run `npm install`, then `npm run dev`.

## Controls

- **OSPF / RIP**: switch routing protocol (switching resets protocol state but preserves the topology).
- **Step +1**: advance one discrete simulation tick.
- **Step Back** and the history slider: inspect earlier snapshots.
- **Play / Pause**: advance automatically once per second.
- **Reset**: reset protocol state while keeping the current topology and RIP options.
- **Select a router**: inspect its routing table; in OSPF, inspect its LSDB as well. Green links show the selected router's current next-hop tree edges.
- **Select a link**: toggle the bidirectional link UP / DOWN. Red dashed links are failed.
- **Disable router**: take the selected router and its adjacent links offline; click again to restore it.
- **Add router**: add a router and a weighted bidirectional link to an existing router.
- **RIP options**: compare Split Horizon and Poison Reverse. RIP treats a metric of 16 as infinity.

## Project structure

```text
src/
  App.jsx       React interface, Cytoscape graph, controls and dashboard
  main.jsx      React entry point
  simEngine.js  Protocol state machine, topology, routing and event generation
  styles.css    Application styling
```

## Simulation model notes

- OSPF advertisements are versioned per origin and propagated one active neighbor hop per tick. Each router runs Dijkstra over the LSAs it has received so far.
- RIP exchanges neighbor vectors synchronously each tick. The implementation caps advertised metrics at 16 and applies the selected split-horizon / poison-reverse rule to outbound advertisements.
- The simulator is intentionally deterministic at the protocol level and designed for learning. It abstracts real packet timing, hello/dead timers, LSA aging, retransmission, authentication, and vendor-specific behavior; it is not a packet-accurate router emulator.
