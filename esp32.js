import {NVS_SIZE,validatePreservedWrites,preserveNvsBefore,verifyNvsAfter,verifyFactoryReset,ownershipCommand} from './relay-preserve.mjs?v=0.5.12';
const $=id=>document.getElementById(id);
let transport=null,loader=null,parts=null,busy=false,ready=false,epoch=0,serialApi,serialMode='',ESPLoader,Transport,md5;
let monitorPort=null,monitorReader=null,monitorTask=null,monitorStopping=false;
let scanActive=false,scanTimer=null,scanId=null,scanBuffer='',scanResults=[];
const log=s=>{$('log').textContent+=String(s)+'\n';$('log').scrollTop=$('log').scrollHeight;};
const error=e=>e?.message||String(e);
const controls=()=>{
 const monitoring=!!monitorPort;
 $('probeUsb').disabled=busy||!!transport||monitoring||!navigator.usb;
 $('connect').disabled=!ready||busy||!!transport||monitoring;
 $('disconnect').disabled=busy||!transport;
 $('files').disabled=busy||monitoring;$('agree').disabled=busy||monitoring;$('factoryReset').disabled=busy||monitoring;
 const reset=$('factoryReset').checked;$('eraseNotice').hidden=!reset;$('agreeDetail').textContent=reset?'All existing relay settings and firmware will be erased before installation.':'The ownership code, Wi-Fi and Cloud settings will be verified unchanged.';$('flash').textContent=reset?'Factory Reset and Flash Relay':'Flash Relay (Preserve Settings)';
 $('flash').disabled=busy||monitoring||!loader||!parts||!$('agree').checked;
 $('openMonitor').disabled=!ready||busy||!!transport||monitoring;
 $('closeMonitor').disabled=busy||!monitoring;
 for(const key of ['wifiSsid','wifiPassword','wifiConnect','wifiStatus','wifiDisconnect','scanWifi','factoryCode','factorySave','hotspotStart','factoryHotspotPassword'])$(key).disabled=busy||!monitorReader||monitorStopping||(scanActive&&key!=='wifiStatus');
};
const addresses={'bootloader.bin':0,'partitions.bin':0x8000,'boot_app0.bin':0xe000,'firmware.bin':0x10000};
const maxSize={'bootloader.bin':0x8000,'partitions.bin':0x1000,'boot_app0.bin':0x2000,'firmware.bin':0x7f0000};
const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join('');
async function validate(files){
 const map=new Map();for(const f of files){if(map.has(f.name))throw Error('Duplicate file '+f.name);map.set(f.name,f);}
 if(map.size!==5||!map.has('relay-manifest.json')||map.get('relay-manifest.json').size>8192)throw Error('Select exactly the five files from one relay artifact.');
 const m=JSON.parse(await map.get('relay-manifest.json').text());
 if(m.schema!==1||m.board!=='seeed_xiao_esp32s3'||!/^\d+\.\d+\.\d+$/.test(m.version)||!Array.isArray(m.parts)||m.parts.length!==4)throw Error('Incompatible relay manifest.');
 const out=[];for(const [name,address] of Object.entries(addresses)){
  const list=m.parts.filter(x=>x.name===name),f=map.get(name);if(list.length!==1||!f)throw Error('Missing '+name);
  const p=list[0];if(p.address!==address||p.size!==f.size||f.size<1||f.size>maxSize[name]||!(/^[a-f0-9]{64}$/.test(p.sha256)))throw Error('Invalid metadata: '+name);
  const data=new Uint8Array(await f.arrayBuffer());if(await sha(data)!==p.sha256)throw Error('Hash mismatch: '+name);
  if((name==='bootloader.bin'||name==='firmware.bin')&&(data.length<24||data[0]!==0xe9||new DataView(data.buffer).getUint16(12,true)!==9))throw Error('Not an ESP32-S3 image: '+name);
  if(name==='partitions.bin'&&(data[0]!==0xaa||data[1]!==0x50))throw Error('Invalid partition table');
  out.push({name,address,data});
 }validatePreservedWrites(out);return {version:m.version,files:out};
}
$('files').onchange=async()=>{const n=++epoch;parts=null;$('agree').checked=false;$('factoryReset').checked=false;controls();try{const p=await validate($('files').files);if(n!==epoch)return;parts=p;$('validation').textContent='Relay '+p.version+' · all four file hashes verified; protected NVS layout checked.';}catch(e){if(n===epoch)$('validation').textContent=error(e);}finally{controls();}};
$('agree').onchange=controls;
$('factoryReset').checked=false;$('agree').checked=false;$('factoryReset').onchange=()=>{$('agree').checked=false;controls();};
async function close(){const t=transport;loader=null;transport=null;if(t)try{await t.disconnect();}catch(e){log('Disconnect: '+error(e));}controls();}
$('connect').onclick=async()=>{if(busy||!ready)return;busy=true;controls();try{
 log('Opening '+serialMode+' chooser for Espressif USB vendor 303a.');
 const port=await serialApi.requestPort({filters:[{usbVendorId:0x303a}]});
 const info=port.getInfo?.();if(info)log('Selected port: '+JSON.stringify(info));
 transport=new Transport(port,false);
 const candidate=new ESPLoader({transport,baudrate:115200,terminal:{clean(){},writeLine:log,write:log},debugLogging:false});
 $('connection').textContent='Detecting chip…';
 const chip=await candidate.main('no_reset');
 if(candidate.chip?.CHIP_NAME!=='ESP32-S3'||candidate.secureDownloadMode)throw Error('Expected ESP32-S3 in normal ROM download mode; detected '+chip);
 loader=candidate;$('connection').textContent='Connected: '+chip;
}catch(e){$('connection').textContent=error(e);log(error(e));await close();}finally{busy=false;controls();}};
$('probeUsb').onclick=async()=>{if(busy||transport||!navigator.usb)return;busy=true;controls();try{
 // Read only the selected USB descriptor, without opening or claiming an interface.
 log('Opening direct WebUSB device chooser (all vendors). Select only the connected relay.');
 const d=await navigator.usb.requestDevice({filters:[]});
 const hexId=n=>n.toString(16).padStart(4,'0');
 log('USB device: '+(d.productName||'Unnamed')+' '+hexId(d.vendorId)+':'+hexId(d.productId));
 for(const cfg of d.configurations??[])for(const i of cfg.interfaces??[])for(const a of i.alternates??[]){
  log('Configuration '+cfg.configurationValue+', interface '+i.interfaceNumber+', class '+a.interfaceClass+', subclass '+a.interfaceSubclass+', protocol '+a.interfaceProtocol);
 }
 $('connection').textContent=d.vendorId===0x303a?'Espressif USB detected. Click Connect ESP32-S3 next.':'USB detected, but vendor is not Espressif (303a). Check board and boot mode.';
}catch(e){$('connection').textContent='USB probe: '+error(e);log('USB probe: '+error(e));}finally{busy=false;controls();}};
$('disconnect').onclick=async()=>{if(busy)return;busy=true;controls();try{await close();$('connection').textContent='Disconnected.';}finally{busy=false;controls();}};
$('flash').onclick=async()=>{if(busy||!loader||!parts||!$('agree').checked)return;
 const reset=$('factoryReset').checked;
 if(!confirm(reset?'FACTORY RESET: erase ALL relay flash, including ownership, Wi-Fi, Cloud credentials and old firmware, then install '+parts.version+'? This cannot be undone. Cloud registration is not removed.':'Update relay '+parts.version+' firmware while preserving the existing ownership code, Wi-Fi and Cloud settings?'))return;
 busy=true;controls();$('progress').value=0;let wake,before,writing=false;
 try{try{wake=await navigator.wakeLock?.request('screen');}catch{}
 const fs=parts.files;const totalBytes=fs.reduce((n,f)=>n+f.data.length,0);
 const blankDigest=md5.ArrayBuffer.hash(new Uint8Array(NVS_SIZE).fill(0xff).buffer);
 if(reset){validatePreservedWrites(fs);if(typeof loader.flashMd5sum!=='function')throw Error('Cannot verify factory reset; no writes made.');log('Factory reset explicitly selected: full chip erase, then validated firmware installation.');}
 else{$('state').textContent='Checking existing partition table and ownership storage…';before=await preserveNvsBefore(loader,fs,blankDigest);log('Protected NVS region checked (0x9000–0xdfff). Only the on-device checksum is checked; contents are never read or uploaded.');}
 $('state').textContent=reset?'Erasing all flash and reinstalling firmware. Keep the phone awake and connected.':'Writing flash without erasing ownership storage. Keep the phone awake and connected.';writing=true;
 await loader.writeFlash({fileArray:fs.map(({address,data})=>({address,data})),flashSize:'keep',flashMode:'keep',flashFreq:'keep',eraseAll:reset,compress:true,calculateMD5Hash:data=>md5.ArrayBuffer.hash(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)),reportProgress:(i,w,t)=>{const prev=fs.slice(0,i).reduce((n,f)=>n+f.data.length,0);const fraction=t?Math.min(1,w/t):0;const pct=Math.min(99,Math.round(100*(prev+fraction*fs[i].data.length)/totalBytes));$('progress').value=pct;$('state').textContent=fs[i].name+' · '+w+' / '+t+' bytes · '+pct+'% overall';}});
 $('state').textContent=reset?'Verifying that settings storage is erased…':'Checking that ownership storage is unchanged…';
 if(reset){await verifyFactoryReset(loader,blankDigest);log('Factory reset: ownership and settings storage verified blank.');}
 else{await verifyNvsAfter(loader,before);log('Ownership and settings storage: verified unchanged.');}
 $('progress').value=100;$('state').textContent=reset?'Factory reset and firmware verified. Disconnect and tap RESET. For firmware 0.1.16 or newer, use Tank Monitor to set up Wi-Fi before registering ownership.':'Firmware verified. Ownership code and saved settings preserved. Disconnect and tap RESET.';
 }catch(e){$('state').textContent=(writing?'Flash or settings verification failed: ':'Preflight stopped before any flash writes: ')+error(e)+' — re-enter BOOT mode before retrying.';log(error(e));await close();}finally{before=null;try{await wake?.release();}catch{}busy=false;$('agree').checked=false;$('factoryReset').checked=false;controls();}};
$('copy').onclick=()=>navigator.clipboard.writeText($('log').textContent).catch(e=>log(error(e)));
// Normal application mode monitor is deliberately independent of ROM flashing.
function logMonitor(text){
 const pre=$('monitorLog');pre.textContent=(pre.textContent+text).slice(-120000);pre.scrollTop=pre.scrollHeight;
}
async function readMonitor(port){
 const decoder=new TextDecoder();
 let recoveries=0;
 while(monitorPort===port&&!monitorStopping){
  let reader, retry=false;
  try{
   if(!port.readable)throw Error('USB serial read stream unavailable.');
   reader=port.readable.getReader();monitorReader=reader;controls();
   while(!monitorStopping){
    const {value,done}=await reader.read();if(done)break;
    if(value?.byteLength){const text=decoder.decode(value,{stream:true});logMonitor(text);parseWifiScan(text);}
   }
  }catch(e){
   // The Android WebUSB serial polyfill loses its stream if a zero-length
   // USB packet is enqueued as a byte chunk. Its next readable getter creates
   // a new stream. Recover the read side without resetting the actual board.
   retry=!monitorStopping&&serialMode.startsWith('WebUSB')&&/enqueue/i.test(error(e));
   if(retry){
    if(++recoveries===1)logMonitor('\n[Recovered an empty USB serial packet; monitoring continues.]\n');
   }else if(!monitorStopping)logMonitor('\nSerial read ended: '+error(e)+'\n');
  }finally{
   if(reader){reader.releaseLock();if(monitorReader===reader)monitorReader=null;}
   controls();
  }
  if(!retry)break;
  await new Promise(resolve=>setTimeout(resolve,25));
 }
 if(monitorPort===port&&!monitorStopping)$('monitorStatus').textContent='Serial stream ended. Close the monitor and reconnect if needed.';
 controls();
}
$('openMonitor').onclick=async()=>{
 if(busy||transport||monitorPort||!ready)return;busy=true;controls();
 try{
  const port=await serialApi.requestPort({filters:[{usbVendorId:0x303a}]});
  monitorStopping=false;scanBuffer='';monitorPort=port;await port.open({baudRate:115200});
  if(!port.readable||!port.writable)throw Error('Port did not expose readable and writable streams.');
  $('monitorStatus').textContent='Connected · 115200 baud. Waiting for readings.';
  $('wifiMessage').textContent='';
  logMonitor('\n--- Serial monitor connected ---\n');
  monitorTask=readMonitor(port);
 }catch(e){
  $('monitorStatus').textContent='Monitor connection failed: '+error(e);
  if(monitorPort)try{await monitorPort.close();}catch{}
  monitorPort=null;
 }finally{busy=false;controls();}
};
$('closeMonitor').onclick=async()=>{
 if(busy||!monitorPort)return;busy=true;monitorStopping=true;controls();
 try{if(monitorReader)await monitorReader.cancel();await monitorTask;await monitorPort.close();}
 catch(e){logMonitor('\nMonitor close: '+error(e)+'\n');}
 finally{monitorPort=null;monitorReader=null;monitorTask=null;finishScan('Monitor disconnected.');$('monitorStatus').textContent='Disconnected.';$('wifiPassword').value='';$('factoryCode').value='';busy=false;controls();}
};
$('copyMonitor').onclick=()=>navigator.clipboard.writeText($('monitorLog').textContent.replace(/(Factory setup Wi-Fi password \(private; do not share log\):\s*)[^\r\n]*/g,'$1[redacted]')).catch(e=>{$('monitorStatus').textContent=error(e);});
function encodeWifi(ssid,password){
 const encoder=new TextEncoder(),s=encoder.encode(ssid),p=encoder.encode(password);
 if(!s.length||s.length>32||s.includes(0))throw Error('SSID must be 1–32 bytes.');
 if(p.length&&(p.length<8||p.length>63||p.includes(0)))throw Error('Wi-Fi password must be 8–63 bytes, or empty for an open network.');
 const hex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
 return 'WIFI '+hex(s)+' '+(p.length?hex(p):'-')+'\n';
}
async function sendMonitor(command,message,status='wifiMessage'){
 if(busy||!monitorPort?.writable||!monitorReader||monitorStopping)return;
 busy=true;controls();let writer;
 try{
  writer=monitorPort.writable.getWriter();await writer.write(new TextEncoder().encode(command));
  $(status).textContent=message;
 }catch(e){$(status).textContent='USB command failed: '+error(e);}
 finally{writer?.releaseLock();busy=false;controls();}
}
function renderWifiScan(){
 const root=$('wifiScanResults');root.replaceChildren();
 for(const r of [...scanResults].sort((a,b)=>b.rssi-a.rssi)){
  const button=document.createElement('button');button.type='button';
  button.textContent=r.ssid+' · Channel '+r.channel+' · '+r.rssi+' dBm'+(r.security===0?' · Open':' · Secured');
  button.onclick=()=>{$('wifiSsid').value=r.ssid;$('wifiPassword').focus();};
  root.append(button);
 }
}
function finishScan(message){
 clearTimeout(scanTimer);scanTimer=null;scanActive=false;
 $('wifiScanStatus').textContent=message;controls();
}
function parseWifiScan(chunk){
 // Radio and USB logs can be fragmented. Only complete JSON objects count.
 scanBuffer=(scanBuffer+chunk).slice(-8192);let consumed=0;
 for(const match of scanBuffer.matchAll(/\{[^{}]*\}/g)){
  consumed=match.index+match[0].length;
  let r;try{r=JSON.parse(match[0]);}catch{continue;}
  if(!r.wifiScan||!scanActive)continue;
  if(scanId!==null&&r.id!==scanId)continue;
  if(scanId===null)scanId=r.id;
  if(r.wifiScan==='network'&&/^(?:[a-f0-9]{2}){1,32}$/i.test(r.ssidHex)&&Number.isFinite(r.rssi)&&Number.isInteger(r.channel)){
   const ssid=new TextDecoder().decode(Uint8Array.from(r.ssidHex.match(/../g),v=>parseInt(v,16)));
   scanResults.push({ssid,rssi:r.rssi,channel:r.channel,security:r.security});
   renderWifiScan();$('wifiScanStatus').textContent='Scanning… '+scanResults.length+' access point(s) received.';
  }else if(r.wifiScan==='done'){
   const missing=r.reported-scanResults.length;
   finishScan(r.count===0?'No 2.4 GHz Wi-Fi networks found.':r.count+' access point(s) detected · '+scanResults.length+' listed.'+(missing>0?' Some serial records were incomplete; scan again to retrieve them.':'')+(r.count>r.reported?' Results capped at '+r.reported+'.':''));
  }else if(r.wifiScan==='error'){finishScan('Relay scan failed (code '+r.code+'). Try again.');}
 }
 if(consumed)scanBuffer=scanBuffer.slice(consumed);
}
$('scanWifi').onclick=()=>{
 if(busy||!monitorReader||scanActive)return;
 scanActive=true;scanId=null;scanResults=[];scanBuffer='';renderWifiScan();$('wifiScanStatus').textContent='Scanning 2.4 GHz Wi-Fi networks…';controls();
 scanTimer=setTimeout(()=>finishScan('Scan response timed out. Confirm relay firmware 0.1.2 or newer and try again.'),35000);
 void sendMonitor('SCAN\n','Wi-Fi scan requested over USB.');
};
$('wifiConnect').onclick=()=>{
 try{
  const password=$('wifiPassword').value;if(!password&&!confirm('Connect to an open Wi-Fi network with no password?'))return;
  const command=encodeWifi($('wifiSsid').value,password);$('wifiPassword').value='';
  void sendMonitor(command,'Credentials sent over USB only. Wait for Wi-Fi status and IP address in the readings log.');
 }catch(e){$('wifiMessage').textContent=error(e);}
};
$('wifiStatus').onclick=()=>sendMonitor('STATUS\n','Status requested.');
$('wifiDisconnect').onclick=()=>sendMonitor('DISCONNECT\n','Wi-Fi disconnect requested.');
window.addEventListener('beforeunload',e=>{if(busy||monitorPort){e.preventDefault();e.returnValue='';}});
try{
 ({ESPLoader,Transport}=await import('https://unpkg.com/esptool-js@0.7.1/bundle.js'));
 ({default:md5}=await import('https://esm.sh/spark-md5@3.0.2'));if(md5.ArrayBuffer.hash(new Uint8Array([97,98,99]).buffer)!=='900150983cd24fb0d6963f7d28e17f72')throw Error('MD5 verification self-test failed');
 const android=/Android/i.test(navigator.userAgent)||navigator.userAgentData?.platform==='Android';
 // Android may expose navigator.serial but its chooser need not enumerate
 // USB CDC devices. Prefer the proven WebUSB path when USB is available.
 log('Browser: '+navigator.userAgent);
 log('WebUSB: '+(navigator.usb?'available':'unavailable')+' · Web Serial: '+(navigator.serial?'available':'unavailable'));
 if(navigator.usb&&(android||!navigator.serial)){
  ({serial:serialApi}=await import('https://unpkg.com/web-serial-polyfill@1.0.15/dist/serial.js'));
  serialMode='WebUSB (serial compatibility)';
 }else if(navigator.serial){serialApi=navigator.serial;serialMode='Web Serial';}
 if(!serialApi)throw Error('No supported USB/serial API. Open in Chrome or Edge over HTTPS.');
 ready=true;log('Transport selected: '+serialMode);$('connection').textContent='Ready · '+serialMode+'. Enter BOOT mode, then connect.';
}catch(e){$('connection').textContent='Unable to load flasher: '+error(e);log(error(e));}controls();

function sendOwnership(action){
 let command;try{command=ownershipCommand(action,$('factoryCode').value);}catch(e){$('ownershipMessage').textContent=error(e);return;}
 const hotspot=action==='HOTSPOT';
 if(!confirm(hotspot?'Activate the relay’s temporary setup hotspot and restart it? Existing settings are retained, but monitoring may be interrupted.':'Program this ownership code permanently on this relay? Check that the code was issued for this relay.'))return;
 $('factoryCode').value='';void sendMonitor(command,hotspot?'Hotspot request sent over USB. Check the log for authorized or rejected, then look for TroutSense-Setup- in Wi-Fi settings.':'Ownership code sent over USB. Check the log for configured or rejected.','ownershipMessage');
}
$('factorySave').onclick=()=>sendOwnership('OWNERSHIP');
$('hotspotStart').onclick=()=>sendOwnership('HOTSPOT');

$('factoryHotspotPassword').onclick=()=>sendMonitor('FACTORY-HOTSPOT\n','Check the private temporary Wi-Fi password in the serial monitor. Copy Readings Log redacts it.','ownershipMessage');
