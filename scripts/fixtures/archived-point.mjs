// Assemble a real pending ledger using storage APIs. New screens must not be
// able to select the retired point even to set up an upgrade fixture.
import {makeQuickGroup, makeQuickSamples, quickGroupSlots} from "../../public/field/quick-sampling.mjs";
export async function archivedGroup(store,point,people,code) {
  const eventId=crypto.randomUUID();
  const event=await store.saveLocal({kind:"samplingEvent",id:eventId,base:0,action:"创建",
    data:{code:"EVENT-"+eventId,pointId:point.id,startedAt:new Date().toISOString(),eventStatus:"进行中",people,files:[]}});
  const made=makeQuickGroup({rows:(await store.snapshot()).records,event,sampleTypeCode:"RS"});
  await store.saveLocalBatch(made.records);
  const rows=(await store.snapshot()).records,slot=quickGroupSlots(rows,made.selectedId)[0];
  if (code) {
    const samples=makeQuickSamples({slots:[slot],rows,entries:{[slot.id]:code},confirmed:true,independent:true,people});
    await store.saveLocalBatch(samples);
  }
  return {eventId,slot,groupId:made.selectedId};
}
