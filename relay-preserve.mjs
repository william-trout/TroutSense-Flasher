// The XIAO ESP32-S3 factory NVS layout is immutable across relay updates.
export const NVS_START=0x9000,NVS_SIZE=0x5000,PARTITION_START=0x8000,SECTOR=0x1000;
const NVS_END=NVS_START+NVS_SIZE,FLASH_END=0x800000;
const sectorEnd=(address,size)=>Math.ceil((address+size)/SECTOR)*SECTOR;
export const blank=bytes=>bytes.length>0&&bytes.every(b=>b===0xff);
export function partitionLayout(data,{allowBlank=false}={}){
 if(!(data instanceof Uint8Array)||data.length<32||data.length>SECTOR)throw Error('Invalid relay partition table length.');
 if(allowBlank&&blank(data))return null;
 const entries=[],dv=new DataView(data.buffer,data.byteOffset,data.byteLength);
 for(let pos=0;pos+32<=data.length;pos+=32){
  const magic=dv.getUint16(pos,true);
  if(magic===0xffff||magic===0xebeb)break;
  if(magic!==0x50aa)throw Error('Unsupported partition table entry; no flash writes allowed.');
  const type=data[pos+2],subtype=data[pos+3],offset=dv.getUint32(pos+4,true),size=dv.getUint32(pos+8,true);
  const label=new TextDecoder().decode(data.subarray(pos+12,pos+28)).split('\0')[0];
  if(!size||offset%SECTOR||size%SECTOR||offset< NVS_START||offset+size>FLASH_END)throw Error('Invalid partition boundaries: '+label);
  if(entries.some(e=>offset<e.offset+e.size&&offset+size>e.offset))throw Error('Overlapping relay partitions.');
  entries.push({type,subtype,offset,size,label});
 }
 const nvs=entries.filter(e=>e.type===1&&e.subtype===2),ota=entries.filter(e=>e.type===1&&e.subtype===0),app=entries.find(e=>e.type===0&&e.offset===0x10000);
 if(nvs.length!==1||nvs[0].offset!==NVS_START||nvs[0].size!==NVS_SIZE)throw Error('Unsupported NVS layout. Ownership code preservation cannot be guaranteed.');
 if(ota.length!==1||ota[0].offset!==0xe000||ota[0].size!==0x2000||!app)throw Error('Unsupported OTA/application layout.');
 return {entries,nvs:nvs[0],app};
}
export function validatePreservedWrites(files){
 const named=new Map(files.map(f=>[f.name,f]));
 if(named.size!==4||files.length!==4)throw Error('Expected all four relay images.');
 const limits={'bootloader.bin':[0,PARTITION_START],'partitions.bin':[PARTITION_START,NVS_START],'boot_app0.bin':[NVS_END,0x10000],'firmware.bin':[0x10000,FLASH_END]};
 for(const [name,[start,end]] of Object.entries(limits)){
  const f=named.get(name);
  if(!f||f.address!==start||!f.data.length||sectorEnd(start,f.data.length)>end)throw Error('Image crosses a protected flash boundary: '+name);
  if(start<NVS_END&&sectorEnd(start,f.data.length)>NVS_START)throw Error('Image overlaps relay ownership storage.');
 }
 const layout=partitionLayout(named.get('partitions.bin').data);
 if(sectorEnd(0x10000,named.get('firmware.bin').data.length)>layout.app.offset+layout.app.size)throw Error('Firmware exceeds the application partition.');
 return layout;
}
export async function preserveNvsBefore(loader,files,blankDigest){
 validatePreservedWrites(files);
 if(typeof loader.readFlash!=='function'||typeof loader.flashMd5sum!=='function')throw Error('Flasher library cannot verify ownership storage. No flash writes were made.');
 const table=await loader.readFlash(PARTITION_START,SECTOR);
 if(!(table instanceof Uint8Array)||table.length!==SECTOR)throw Error('Could not verify existing partition table.');
 const layout=partitionLayout(table,{allowBlank:true});
 // Ask the stub for a digest only. Ownership verifiers, passwords and device
 // credentials never leave the relay or enter the browser.
 const digest=await loader.flashMd5sum(NVS_START,NVS_SIZE);
 if(typeof digest!=='string'||!/^[a-f0-9]{32}$/i.test(digest))throw Error('Could not verify existing ownership storage.');
 if(!layout&&digest.toLowerCase()!==blankDigest.toLowerCase())throw Error('No partition table, but existing credentials found. Refusing to change flash.');
 return digest.toLowerCase();
}
export async function verifyNvsAfter(loader,before){
 const after=await loader.flashMd5sum(NVS_START,NVS_SIZE);
 if(typeof after!=='string'||after.toLowerCase()!==before)throw Error('Protected ownership storage failed verification. Do not erase flash or reprogram the ownership code; inspect the relay first.');
}

// A factory reset is deliberately distinct from preservation; a blank digest is mandatory.
export async function verifyFactoryReset(loader,blankDigest){
 if(!/^[a-f0-9]{32}$/i.test(blankDigest))throw Error('Invalid erased settings checksum.');
 const after=await loader.flashMd5sum(NVS_START,NVS_SIZE);
 if(typeof after!=='string'||after.toLowerCase()!==blankDigest.toLowerCase())throw Error('Factory reset settings verification failed. Do not boot the relay until the flash is verified.');
}
export function ownershipCommand(action,raw){
 if(action!=='OWNERSHIP'&&action!=='HOTSPOT')throw Error('Unsupported ownership action.');
 const code=raw.trim().toUpperCase().replaceAll('-','');
 if(!/^[23456789BCDFGHJKMNPQRSTVWXZ]{8}$/.test(code))throw Error('Enter the eight-character ownership code issued by Cloud Admin.');
 return action+' '+code+'\n';
}
