export async function installPWA(){
 const status=document.querySelector('#offline-status'),update=document.querySelector('#update-app');
 if(!('serviceWorker' in navigator)){status.textContent='Dieser Browser unterstützt keinen Offline-Start.';return;}
 try{
  const registration=await navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'});
  let reload=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{update.hidden=true;if(reload)location.reload();});
  const ready=()=>{status.textContent='App-Dateien offline bereit · Karten nach erstem Abgleich verfügbar';};
  navigator.serviceWorker.ready.then(ready);
  function waiting(){
   update.hidden=!registration.waiting;
   if(update.hidden)return;
   update.onclick=()=>{
    // Another tab may already have activated this worker since the button appeared.
    const worker=registration.waiting;
    update.hidden=true;reload=true;
    if(worker)worker.postMessage('ACTIVATE_UPDATE');
    else location.reload();
   };
  }
  waiting();registration.addEventListener('updatefound',()=>{const worker=registration.installing;worker?.addEventListener('statechange',()=>{if(worker.state==='installed')waiting();});});
  window.addEventListener('online',()=>registration.update().catch(()=>{}));
  navigator.storage?.persist?.().catch(()=>{});
 }catch{status.textContent='Offline-Start noch nicht eingerichtet. Bitte online neu laden.';}
}
