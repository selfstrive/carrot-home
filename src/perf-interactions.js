/* Drag-time repaint guard. Cards transition box-shadow, so repainting the
 * shadow on every pointermove dominates drag frames. Mark the body with
 * hearth-dragging while a drag inside the dashboard is in progress; the
 * opt-in CSS snippet then drops shadows and transitions for that window. */
;(()=>{
  if(window.__carrotPerfInteractions)return;
  window.__carrotPerfInteractions=true;
  const doc=document,scope='.hearth-card, .hearth-view, .hearth-dashboard',c='hearth-dragging';
  const state={x:0,y:0,target:null,armed:false};
  const hit=event=>{try{return!!event.target?.closest?.(scope);}catch(e){return false;}};
  const add=()=>{try{doc.body?.classList.add(c);}catch(e){}};
  const clear=()=>{state.armed=false;state.target=null;try{doc.body?.classList.remove(c);}catch(e){}};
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
  const passive={capture:true,passive:true};
  doc.addEventListener('pointerdown',down,passive);
  doc.addEventListener('pointermove',move,passive);
  doc.addEventListener('pointerup',clear,passive);
  doc.addEventListener('pointercancel',clear,passive);
  doc.addEventListener('dragstart',start,passive);
  doc.addEventListener('dragend',clear,passive);
  doc.addEventListener('drop',clear,passive);
  window.addEventListener('blur',clear,true);
  doc.addEventListener('visibilitychange',()=>{try{if(doc.visibilityState==='hidden')clear();}catch(e){}},true);
  try{if(doc.body)doc.body.dataset.carrotPerfInteractions='1';}catch(e){}
})();
