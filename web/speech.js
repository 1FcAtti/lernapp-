export function choosePortugueseVoice(voices,offline=false){
 return voices.filter(v=>/^pt(?:-|_)/i.test(v.lang)&&(!offline||v.localService))
  .sort((a,b)=>Number(/^pt[-_]br$/i.test(b.lang))-Number(/^pt[-_]br$/i.test(a.lang))||Number(b.localService)-Number(a.localService))[0]||null;
}
let activeUtterance=null;
export function stopSpeech(){globalThis.speechSynthesis?.cancel();activeUtterance=null;}
export function speakPortuguese(text,onError=()=>{}){
 const synth=globalThis.speechSynthesis,Utterance=globalThis.SpeechSynthesisUtterance;
 if(!synth||!Utterance){onError('Dieser Browser bietet keine Sprachausgabe.');return false;}
 const offline=globalThis.navigator?.onLine===false;
 const voice=choosePortugueseVoice(synth.getVoices(),offline);
 if(offline&&!voice){onError('Offline ist noch keine portugiesische Systemstimme verfügbar. Lade auf deinem Gerät eine portugiesische Stimme herunter.');return false;}
 stopSpeech();const utterance=new Utterance(String(text).replace(/\(Eu\)/g,'Eu'));
 utterance.lang=voice?.lang||'pt-BR';if(voice)utterance.voice=voice;utterance.rate=0.9;
 utterance.onerror=e=>{if(!['canceled','interrupted'].includes(e.error))onError('Vorlesen gerade nicht möglich. Prüfe die portugiesische Systemstimme und die Lautstärke.');};
 utterance.onend=()=>{activeUtterance=null;};activeUtterance=utterance;
 synth.speak(utterance);return true;
}
