import test from 'node:test';
import assert from 'node:assert/strict';
import {installPWA} from '../web/pwa.js';
test('PWA update survives activation in another tab before click; normal activation reloads',async()=>{
 const saved=Object.fromEntries(['document','navigator','window','location'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 const status={},button={};let reloads=0,posted=[],controller;
 const registration={waiting:{postMessage:m=>posted.push(m)},addEventListener(){}};
 try{
  Object.defineProperty(globalThis,'document',{configurable:true,value:{querySelector:s=>s==='#offline-status'?status:button}});
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{serviceWorker:{register:async()=>registration,ready:Promise.resolve(),addEventListener:(e,fn)=>controller=fn}}});
  Object.defineProperty(globalThis,'window',{configurable:true,value:{addEventListener(){}}});
  Object.defineProperty(globalThis,'location',{configurable:true,value:{reload(){reloads++;}}});
  await installPWA();assert.equal(button.hidden,false);
  registration.waiting=null;assert.doesNotThrow(()=>button.onclick());assert.equal(reloads,1);assert.equal(button.hidden,true);
  registration.waiting={postMessage:m=>posted.push(m)};
  await installPWA();button.onclick();assert.deepEqual(posted,['ACTIVATE_UPDATE']);controller();assert.equal(reloads,2);
 }finally{for(const [k,d] of Object.entries(saved))if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}
});
