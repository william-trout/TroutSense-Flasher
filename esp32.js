const $=id=>document.getElementById(id);
let transport=null,loader=null,parts=null,busy=false,ready=false,epoch=0,serialApi,ESPLoader,Transport,md5;
const log=s=>{$('log').textContent+=String(s)+'\n';$('log').scrollTop=$('log').scrollHeight;};
const error=e=>e?.message||String(e);
const controls=()=>{$('connect').disabled=!ready||busy||!!transport;$('disconnect').disabled=busy||!transport;$('files').disabled=busy;$('agree').disabled=busy;$('flash').disabled=busy||!loader||!parts||!$('agree').checked;};
const addresses={'bootloader.bin':0,'partitions.bin':0x8000,'boot_app0.bin':0xe000,'firmware.bin':0x10000};
const maxSize={'bootloader.bin':0x8000,'partitions.bin':0x6000,'boot_app0.bin':0x2000,'firmware.bin':0x7f0000};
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
 }return {version:m.version,files:out};
}
$('files').onchange=async()=>{const n=++epoch;parts=null;$('agree').checked=false;controls();try{const p=await validate($('files').files);if(n!==epoch)return;parts=p;$('validation').textContent='Relay '+p.version+' · all four file hashes verified.';}catch(e){if(n===epoch)$('validation').textContent=error(e);}finally{controls();}};
$('agree').onchange=controls;
async function close(){const t=transport;loader=null;transport=null;if(t)try{await t.disconnect();}catch(e){log('Disconnect: '+error(e));}controls();}
$('connect').onclick=async()=>{if(busy||!ready)return;busy=true;controls();try{
 const port=await serialApi.requestPort({filters:[{usbVendorId:0x303a}]});
 transport=new Transport(port,false);
 const candidate=new ESPLoader({transport,baudrate:115200,terminal:{clean(){},writeLine:log,write:log},debugLogging:false});
 $('connection').textContent='Detecting chip…';
 const chip=await candidate.main('no_reset');
 if(candidate.chip?.CHIP_NAME!=='ESP32-S3'||candidate.secureDownloadMode)throw Error('Expected ESP32-S3 in normal ROM download mode; detected '+chip);
 loader=candidate;$('connection').textContent='Connected: '+chip;
}catch(e){$('connection').textContent=error(e);log(error(e));await close();}finally{busy=false;controls();}};
$('disconnect').onclick=async()=>{if(busy)return;busy=true;controls();try{await close();$('connection').textContent='Disconnected.';}finally{busy=false;controls();}};
$('flash').onclick=async()=>{if(busy||!loader||!parts||!$('agree').checked)return;
 if(!confirm('Write complete relay '+parts.version+' firmware to the connected ESP32-S3?'))return;
 busy=true;controls();$('progress').value=0;let wake;
 try{try{wake=await navigator.wakeLock?.request('screen');}catch{}
 const fs=parts.files;const totalBytes=fs.reduce((n,f)=>n+f.data.length,0);$('state').textContent='Writing flash. Keep the phone awake and connected.';
 await loader.writeFlash({fileArray:fs.map(({address,data})=>({address,data})),flashSize:'keep',flashMode:'keep',flashFreq:'keep',eraseAll:false,compress:true,calculateMD5Hash:data=>md5.ArrayBuffer.hash(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)),reportProgress:(i,w,t)=>{const prev=fs.slice(0,i).reduce((n,f)=>n+f.data.length,0);const fraction=t?Math.min(1,w/t):0;const pct=Math.min(99,Math.round(100*(prev+fraction*fs[i].data.length)/totalBytes));$('progress').value=pct;$('state').textContent=fs[i].name+' · '+w+' / '+t+' bytes · '+pct+'% overall';}});
 $('progress').value=100;$('state').textContent='Write and library verification complete. Disconnect and tap RESET.';
 }catch(e){$('state').textContent='Flash failed: '+error(e)+' — re-enter BOOT mode before retrying.';log(error(e));await close();}finally{try{await wake?.release();}catch{}busy=false;$('agree').checked=false;controls();}};
$('copy').onclick=()=>navigator.clipboard.writeText($('log').textContent).catch(e=>log(error(e)));
window.addEventListener('beforeunload',e=>{if(busy){e.preventDefault();e.returnValue='';}});
try{
 ({ESPLoader,Transport}=await import('https://unpkg.com/esptool-js@0.7.1/bundle.js'));
 ({default:md5}=await import('https://esm.sh/spark-md5@3.0.2'));if(md5.ArrayBuffer.hash(new Uint8Array([97,98,99]).buffer)!=='900150983cd24fb0d6963f7d28e17f72')throw Error('MD5 verification self-test failed');
 serialApi=navigator.serial;if(!serialApi&&navigator.usb)({serial:serialApi}=await import('https://unpkg.com/web-serial-polyfill@1.0.15/dist/serial.js'));
 if(!serialApi)throw Error('No supported USB/serial API. Open in Chrome or Edge over HTTPS.');
 ready=true;$('connection').textContent='Ready. Enter BOOT mode, then connect.';
}catch(e){$('connection').textContent='Unable to load flasher: '+error(e);log(error(e));}controls();
