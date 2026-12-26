import test from 'node:test';
import assert from 'node:assert/strict';
import {partitionLayout,validatePreservedWrites,preserveNvsBefore,verifyNvsAfter,verifyFactoryReset,ownershipCommand,NVS_START,NVS_SIZE,PARTITION_START} from './relay-preserve.mjs';
function table(entries){
 const b=new Uint8Array(0x1000).fill(255),d=new DataView(b.buffer);
 entries.forEach(([type,sub,offset,size],i)=>{const p=i*32;d.setUint16(p,0x50aa,true);b[p+2]=type;b[p+3]=sub;d.setUint32(p+4,offset,true);d.setUint32(p+8,size,true);b.fill(0,p+12,p+32);});
 return b;
}
const old=table([[1,2,0x9000,0x5000],[1,0,0xe000,0x2000],[0,0x10,0x10000,0x140000],[0,0x11,0x150000,0x140000]]);
const next=table([[1,2,0x9000,0x5000],[1,0,0xe000,0x2000],[0,0x10,0x10000,0x300000],[0,0x11,0x310000,0x300000],[1,0x82,0x610000,0x1e0000],[1,3,0x7f0000,0x10000]]);
const files=()=>[{name:'bootloader.bin',address:0,data:new Uint8Array(15104)},{name:'partitions.bin',address:0x8000,data:next},{name:'boot_app0.bin',address:0xe000,data:new Uint8Array(8192)},{name:'firmware.bin',address:0x10000,data:new Uint8Array(1500000)}];
test('accepts former and expanded app layouts with identical settings storage',()=>{
 assert.equal(partitionLayout(old).nvs.offset,NVS_START);assert.equal(partitionLayout(next).nvs.size,NVS_SIZE);
 assert.equal(validatePreservedWrites(files()).app.size,0x300000);
});
test('rejects oversized partition image, misaddressed image and firmware overflow',()=>{
 let f=files();f[1].data=new Uint8Array(4097);assert.throws(()=>validatePreservedWrites(f),/protected/);
 f=files();f[2].address=0xd000;assert.throws(()=>validatePreservedWrites(f),/protected/);
 f=files();f[3].data=new Uint8Array(0x300001);assert.throws(()=>validatePreservedWrites(f),/exceeds/);
});
test('rejects changed NVS layout or overlapping partition',()=>{
 const wrong=table([[1,2,0x9000,0x4000],[1,0,0xe000,0x2000],[0,0x10,0x10000,0x300000]]);
 assert.throws(()=>partitionLayout(wrong),/NVS/);
 const bad=table([[1,2,0x9000,0x5000],[1,0,0xd000,0x3000],[0,0x10,0x10000,0x300000]]);
 assert.throws(()=>partitionLayout(bad),/Overlapping/);
});
test('uses only partition-table read and on-device NVS checksum before and after',async()=>{
 const calls=[];const md5='a'.repeat(32);
 const loader={readFlash:async(a,n)=>{calls.push(['read',a,n]);return old;},flashMd5sum:async(a,n)=>{calls.push(['digest',a,n]);return md5;}};
 const before=await preserveNvsBefore(loader,files(),'b'.repeat(32));await verifyNvsAfter(loader,before);
 assert.deepEqual(calls,[['read',PARTITION_START,0x1000],['digest',NVS_START,NVS_SIZE],['digest',NVS_START,NVS_SIZE]]);
 await assert.rejects(verifyNvsAfter({flashMd5sum:async()=> 'b'.repeat(32)},before),/failed verification/);
});
test('blank board allowed only if protected NVS region is blank',async()=>{
 const blank=new Uint8Array(0x1000).fill(255),digest='a'.repeat(32);
 const loader={readFlash:async()=>blank,flashMd5sum:async()=>digest};
 await assert.rejects(preserveNvsBefore(loader,files(),'b'.repeat(32)),/existing credentials/);
 assert.equal(await preserveNvsBefore(loader,files(),digest),digest);
});

test('factory reset requires verified erased settings without reading secret contents',async()=>{
 const blank='a'.repeat(32),calls=[];
 await verifyFactoryReset({flashMd5sum:async(a,n)=>{calls.push([a,n]);return blank;}},blank);
 assert.deepEqual(calls,[[NVS_START,NVS_SIZE]]);
 await assert.rejects(verifyFactoryReset({flashMd5sum:async()=> 'b'.repeat(32)},blank),/verification failed/);
});
test('ownership and hotspot commands validate, normalize and reject injected input',()=>{
 assert.equal(ownershipCommand('HOTSPOT',' bcdf-ghjk '),'HOTSPOT BCDFGHJK\n');
 assert.equal(ownershipCommand('OWNERSHIP','BCDF-GHJK'),'OWNERSHIP BCDFGHJK\n');
 assert.throws(()=>ownershipCommand('HOTSPOT','BCDF\nGHJK'),/eight-character/);
 assert.throws(()=>ownershipCommand('RESET','BCDFGHJK'),/Unsupported/);
});
