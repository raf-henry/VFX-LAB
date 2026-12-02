import assert from 'node:assert/strict';
import { Client } from './node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import { StdioClientTransport } from './node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js';
import WebSocket from './node_modules/ws/wrapper.mjs';
const transport = new StdioClientTransport({command:process.execPath,args:['dist/vfx-mcp-server.js'],env:{...process.env,VFX_WS_PORT:'29843',VFX_EXPORT_DIR:process.cwd()+'/test-exports'}});
const client = new Client({name:'reconstruction-check',version:'1.0.0'});
let ws;
try {
 await client.connect(transport);
 const {tools}=await client.listTools(); assert.equal(tools.length,7);
 const offline=await client.callTool({name:'trigger_burst',arguments:{}});assert.equal(offline.isError,true);
 ws=new WebSocket('ws://127.0.0.1:29843');await new Promise((ok,no)=>{ws.once('open',ok);ws.once('error',no)});
 const layer={id:'check',name:'Teste & VFX',visible:true,rate:10,burst:20,speed:5,spreadAngle:30,drag:1,accelY:2,lifetime:1,squash:0,color:{start:'#ffffff',end:'#00aaff'},size:{start:1,mid:2,end:0},additive:true,lockedToPart:false};
 const received=new Promise(ok=>ws.once('message',raw=>ok(JSON.parse(raw))));
 const set=await client.callTool({name:'set_vfx_layers',arguments:{layers:[layer]}});assert.ok(!set.isError);assert.equal((await received).type,'SET_LAYERS');
 const state=await client.callTool({name:'get_vfx_state',arguments:{}});assert.equal(JSON.parse(state.content[0].text)[0].name,layer.name);
 const update=await client.callTool({name:'update_layer',arguments:{identifier:'check',patch:{rate:25}}});assert.ok(!update.isError);
 const exported=await client.callTool({name:'export_rbxmx_file',arguments:{effectName:'SmokeTest'}});assert.ok(!exported.isError);console.log(JSON.stringify({tools:tools.map(t=>t.name),offlineError:true,stateUpdate:true,websocketDelivery:true,export:exported.content}));
} finally {ws?.close();await client.close();}
