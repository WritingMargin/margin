import assert from "node:assert/strict";

export async function reviewStyle(tool, revision, candidateId) {
  const view = {candidateId, width:390, nodeId:"headline", properties:["fontSize","letterSpacing"]};
  const trace = await tool("explain_design_style", view);
  assert.equal(trace.cascade["font-size"].applied.source, "styles.masthead.compact");
  assert.equal(trace.cascade["letter-spacing"].applied.source, "customCSS[0]");
  const root = {id:"new-front",kind:"text",as:"h1",style:"masthead",text:"Replaced",css:{fontSize:42}};
  const replacement = await tool("prepare_design", {input:{revision,candidateId, operations:[{op:"replace",surface:"home",id:"front",node:root}],changes:{studio:{customCSS:null}}}});
  assert.deepEqual(replacement.design.studio.home, root);
  const override = await tool("explain_design_style", {...view, width:1280, candidateId:replacement.candidateId,nodeId:root.id});
  assert.equal(override.cascade["font-size"].applied.source, "css");
  assert.ok(override.cascade["font-size"].alternatives.some(rule=>rule.source==="styles.masthead"));
  assert.equal(override.hints[0].property,"font-size");
  await tool("explain_design_style", {candidateId,selector:"["},400);
  const audit = await tool("audit_responsive_design", {candidateId, widths:[320,390,820,1440]});
  assert.deepEqual(audit.viewports.map(row=>row.viewportWidth),audit.widths);
  assert.equal(audit.issueCount,audit.viewports.reduce((n,row)=>n+row.issueCount,0));
  assert.equal(audit.passed,audit.issueCount===0);
  assert.ok(audit.viewports.every(row=>row.pageWidth===row.viewportWidth));
  console.log("Passed MCP style tracing, complete root replacement and multi-width audits.");
}

export async function reviewInteractions(tool, candidateId) {
  const opts={candidateId,width:390,height:844};
  const tab = {nodeId:"my-tabs",selector:"[role=tab]"};
  const steps = [
    {action:"click",nodeId:"links",selector:"[data-nav-toggle]",expect:{expanded:true}},
    {action:"key",...tab,key:"ArrowRight"},
    {action:"check",...tab,index:1,expect:{selected:true,focused:true}},
    {action:"check",nodeId:"west",expect:{visible:true,text:"At dusk"}},
    {action:"click",...tab,expect:{selected:true}},
    {action:"click",nodeId:"methods",selector:"summary",expect:{open:true}},
    {action:"click",nodeId:"figures",selector:"[data-gallery-next]"},
    {action:"check",nodeId:"figure-two",expect:{visible:true}},
    {action:"fill",selector:"[data-collection-search]",value:"forest"},
    {action:"check",selector:".studio-card:not([hidden])",expect:{count:1,text:"Sampling"}},
    {action:"select",selector:"[data-collection-filter]",value:"research"},
    {action:"check",selector:".studio-card:not([hidden])",expect:{count:0}},
  ];
  const test=await tool("test_design_interactions",{...opts,steps,includeScreenshot:true});
  assert.equal(test.passed,true,JSON.stringify(test.steps.filter(step=>!step.passed)));
  const privacy=await tool("test_design_interactions",{...opts,path:"/privacy",steps:[
    {action:"check",nodeId:"links",selector:"[data-nav-toggle]",expect:{visible:false}},
    {action:"check",nodeId:"to-home",expect:{visible:true}},
  ]});
  assert.equal(privacy.passed,true,JSON.stringify(privacy.steps));
  const errors=await tool("test_design_interactions",{...opts,steps:[
    {action:"check",...tab,index:1,expect:{selected:true}},
    {action:"click",selector:".absent"},
  ]});
  assert.equal(errors.passed,false);
  assert.equal(errors.steps.filter(x=>!x.passed).length,2);
  console.log("Passed isolated MCP input, assertions, screenshots and failure reporting.");
}
