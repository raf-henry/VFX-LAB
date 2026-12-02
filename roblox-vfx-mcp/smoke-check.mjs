import assert from 'node:assert/strict';
import { Client } from './node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import { StdioClientTransport } from './node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js';
import WebSocket from './node_modules/ws/wrapper.mjs';

const env = { ...process.env, VFX_WS_PORT: '29843', VFX_EXPORT_DIR: process.cwd() + '/test-exports' };
const transport1 = new StdioClientTransport({ command: process.execPath, args: ['dist/vfx-mcp-server.js'], env });
const transport2 = new StdioClientTransport({ command: process.execPath, args: ['dist/vfx-mcp-server.js'], env });

const client1 = new Client({ name: 'antigravity-hub', version: '2.0.0' });
const client2 = new Client({ name: 'claude-peer', version: '2.0.0' });
let ws;

try {
  // Connect 1st MCP (becomes Hub)
  await client1.connect(transport1);
  const { tools } = await client1.listTools();
  assert.equal(tools.length, 20);
  const { resources } = await client1.listResources();
  assert.equal(resources.length, 3);
  const { prompts } = await client1.listPrompts();
  assert.equal(prompts.length, 3);

  // Connect fake Angular simulator to Hub
  ws = new WebSocket('ws://127.0.0.1:29843');
  await new Promise((ok, no) => { ws.once('open', ok); ws.once('error', no); });

  // Connect 2nd MCP simultaneously on the SAME port (becomes Peer!)
  await client2.connect(transport2);
  await new Promise((r) => setTimeout(r, 300)); // let peer handshake complete

  const layer = {
    id: 'core-1', name: 'CoreFlash', visible: true, rate: 10, burst: 20, emitDelay: 0.1,
    speed: 10, spreadAngle: 30, drag: 2, accelY: 4, lifetime: 1, squash: 0,
    color: { start: '#ffffff', end: '#ff6600' }, size: { start: 1, mid: 2, end: 0 },
    additive: true, lockedToPart: false,
  };

  // Client 1 sets layers -> Client 2 should automatically receive STATE_SYNC!
  await client1.callTool({ name: 'set_vfx_layers', arguments: { layers: [layer] } });
  await new Promise((r) => setTimeout(r, 150));

  const stateFromPeer = await client2.callTool({ name: 'get_vfx_state', arguments: {} });
  const peerLayers = JSON.parse(stateFromPeer.content[0].text);
  assert.equal(peerLayers.length, 1);
  assert.equal(peerLayers[0].name, 'CoreFlash');

  // Client 2 (Peer) runs Macro-Tools (duplicate + scale) -> reflected on Client 1 too!
  await client2.callTool({ name: 'duplicate_layer', arguments: { identifier: 'CoreFlash', newName: 'SmokeTrail' } });
  await client2.callTool({ name: 'scale_vfx', arguments: { factor: 1.5 } });
  await new Promise((r) => setTimeout(r, 150));

  const stateFromHub = await client1.callTool({ name: 'get_vfx_state', arguments: {} });
  const hubLayers = JSON.parse(stateFromHub.content[0].text);
  assert.equal(hubLayers.length, 2);
  assert.equal(hubLayers[0].speed, 15);

  // Client 2 (Peer) requests Contact Sheet -> routed through Hub to browser and back to Client 2!
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw);
    if (msg.type === 'CAPTURE_SEQUENCE') {
      ws.send(JSON.stringify({
        type: 'SEQUENCE_RESULT',
        requestId: msg.requestId,
        contactSheetBase64: 'AAAA',
        frames: msg.delaysMs.map((d) => ({ delayMs: d, telemetry: { fps: 60, totalParticles: 18, clippingPct: 1.2 } })),
      }));
    }
  });
  const seqRes = await client2.callTool({ name: 'get_vfx_sequence', arguments: { delaysMs: [50, 200] } });
  assert.ok(!seqRes.isError);
  assert.equal(seqRes.content.filter((c) => c.type === 'image').length, 1);

  const auditRes = await client2.callTool({ name: 'audit_vfx', arguments: {} });
  const audit = JSON.parse(auditRes.content[0].text);
  assert.ok(['A', 'B', 'C', 'D'].includes(audit.grade));

  const exported = await client2.callTool({ name: 'export_rbxmx_file', arguments: { effectName: 'SmokeTestMultiMCP' } });
  assert.ok(!exported.isError);

  console.log(JSON.stringify({
    toolsCount: tools.length,
    resourcesCount: resources.length,
    promptsCount: prompts.length,
    multiMcpHubAndPeer: true,
    peerContactSheetOk: true,
    auditGrade: audit.grade,
    exportOk: true,
  }));
} finally {
  ws?.close();
  await client2.close();
  await client1.close();
}
