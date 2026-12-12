/* Drag/scroll repaint guard. Cards transition box-shadow, so repainting the
 * shadow on every pointermove dominates drag frames. Mark the body with
 * hearth-dragging while a drag inside the dashboard is in progress; the
 * opt-in CSS snippet then drops shadows and transitions for that window.
 * Scrolling inside the dashboard marks hearth-scrolling the same way, cleared
 * 160 ms after the last scroll, so the snippet can drop the backdrop blur
 * layers while the view is moving. Install is reload-safe: a window-held
 * teardown drops the previous instance's listeners before this one registers. */
;(()=>{
  const win=window,doc=document;
  try{win.__carrotPerfInteractionsDispose?.();}catch(e){}
  win.__carrotPerfInteractions=true;
  const scope='.hearth-card, .hearth-view, .hearth-dashboard',view='.hearth-view, .hearth-dashboard';
  const c='hearth-dragging',sc='hearth-scrolling',state={x:0,y:0,target:null,armed:false},offs=[];
  let timer=0;
  const hit=event=>{try{return!!event.target?.closest?.(scope);}catch(e){return false;}};
  const add=()=>{try{doc.body?.classList.add(c);}catch(e){}};
  const clear=()=>{state.armed=false;state.target=null;try{doc.body?.classList.remove(c);}catch(e){}};
  const inView=event=>{try{
    const t=event.target;
    if(t===doc||t===win)return!!doc.querySelector(view);
    return!!t?.closest?.(view);
  }catch(e){return false;}};
  const stopScroll=()=>{clearTimeout(timer);timer=0;try{doc.body?.classList.remove(sc);}catch(e){}};
  const onScroll=event=>{try{
    if(!inView(event))return;
    doc.body?.classList.add(sc);
    clearTimeout(timer);timer=setTimeout(stopScroll,160);
  }catch(e){}};
  const down=event=>{try{
    if(event.button!==0||!hit(event))return;
    state.x=event.clientX;state.y=event.clientY;state.target=event.target;state.armed=true;
  }catch(e){}};
  const move=event=>{try{
    if(!state.armed)return;
    // A re-rendered card means the pending gesture no longer owns a drag.
    if(state.target&&!state.target.isConnected)return clear();
    if(Math.abs(event.clientX-state.x)<=4&&Math.abs(event.clientY-state.y)<=4)return;
    state.armed=false;add();
  }catch(e){}};
  const start=event=>{try{if(hit(event))add();}catch(e){}};
  const on=(el,t,f,o)=>{try{el.addEventListener(t,f,o);offs.push(()=>el.removeEventListener(t,f,o));}catch(e){}};
  const passive={capture:true,passive:true};
  on(doc,'pointerdown',down,passive);
  on(doc,'pointermove',move,passive);
  on(doc,'pointerup',clear,passive);
  on(doc,'pointercancel',clear,passive);
  on(doc,'dragstart',start,passive);
  on(doc,'dragend',clear,passive);
  on(doc,'drop',clear,passive);
  on(doc,'scroll',onScroll,passive);
  on(win,'blur',clear,true);
  on(doc,'visibilitychange',()=>{try{if(doc.visibilityState==='hidden')clear();}catch(e){}},true);
  on(doc,'visibilitychange',()=>{try{if(doc.visibilityState==='hidden')stopScroll();}catch(e){}},true);
  const dispose=()=>{
    offs.splice(0).forEach(f=>{try{f();}catch(e){}});
    clearTimeout(timer);timer=0;
    try{doc.body?.classList.remove(c,sc);delete doc.body.dataset.carrotPerfInteractions;}catch(e){}
  };
  win.__carrotPerfInteractionsDispose=dispose;
  try{if(doc.body)doc.body.dataset.carrotPerfInteractions='1';}catch(e){}
})();
