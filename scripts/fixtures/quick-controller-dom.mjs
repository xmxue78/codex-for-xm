// Small DOM adapter for controller/unit tests. Full browser-style interactions
// are exercised separately in the package jsdom suite and preview acceptance.
export function quickControllerDocument({listeners=new Map(),nodes=new Map(),query=()=>null}={}) {
  return {hidden:false,activeElement:null,addEventListener:(k,fn)=>listeners.set(k,fn),removeEventListener:k=>listeners.delete(k),
    getElementById:id=>nodes.get(id)||null,querySelectorAll:()=>[],
    querySelector:s=>s==='#q-number'?nodes.get('q-number')||null:query(s)};
}
export async function confirmQuickSave(controller,action='quick-save-page') {
  await controller.handle(action);
  await controller.handle('quick-commit');
}
