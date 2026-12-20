import assert from "node:assert/strict";

const studio = {
  version:1,
  components:{entry:{
    props:{heading:{type:"text",default:"Annotation"}},
    root:{id:"box",kind:"stack",children:[
      {id:"title",kind:"text",as:"h2",text:{bind:"prop.heading"},css:{fontSize:31,compact:{fontSize:21}}},
      {id:"after",kind:"slot",slot:"details",children:[{id:"credit",kind:"text",text:"Read the field report."}]},
    ]},
  }},
  queries:{manuals:{limit:2,contentType:"guide"}},
  home:{id:"index",kind:"stack",children:[
    {id:"headline",kind:"text",as:"h1",text:"Field reports"},
    {id:"first",kind:"component",component:"entry",query:"manuals",props:{heading:{bind:"content.title"}},
      slots:{details:{kind:"link",id:"open",href:{bind:"content.url"},text:"Open manual"}}},
    {id:"second",kind:"component",component:"entry"},
  ]},
};
const byBlock=(tab,id)=>tab.locator('[data-studio-id="'+id+'"]');
const button=(tab,name)=>tab.getByRole("button",{name,exact:true});
const combo=(tab,name)=>tab.getByRole("combobox",{name,exact:true});
const text=(tab,name)=>tab.getByRole("textbox",{name,exact:true});
const section=(tab,title)=>tab.getByText(title,{exact:true}).click();

async function componentEditor(tab,base,shot) {
  await tab.goto(base+"/admin/designer/homepage");
  await tab.getByRole("tab",{name:"Layout",exact:true}).click();
  const proof=tab.frameLocator('iframe[title="Publication preview"]');
  await byBlock(proof,"first--title").waitFor();
  await combo(tab,"Edit layout").selectOption("component:entry");
  await byBlock(proof,"preview--title").click();
  await combo(tab,"Text source").waitFor();
  assert.equal(await combo(tab,"Text source").inputValue(),"prop.heading");
  await button(tab,"Back to outline").click();
  await section(tab,"Component inputs");
  await text(tab,"heading default").fill("From the editor");
  await proof.getByText("From the editor",{exact:true}).waitFor();
  await combo(tab,"Edit layout").selectOption("home");
  await byBlock(proof,"first--after--open").click();
  await combo(tab,"Destination source").waitFor();
  await button(tab,"Back to outline").click();
  await byBlock(proof,"second--title").click();
  await combo(tab,"details slot").selectOption("text");
  await text(tab,"Text").fill("Only the second instance");
  await proof.getByText("Only the second instance").waitFor();
  await button(tab,"Back to outline").click();
  await section(tab,"Library");
  await section(tab,"Post queries");
  await text(tab,"Query name").fill("papers");
  await button(tab,"Add query").click();
  await section(tab,"Filter posts");
  await combo(tab,"Content type").selectOption("article");
  await tab.locator('[data-block="index"]').click();
  await combo(tab,"Add block").selectOption("component:entry");
  await section(tab,"Post query");
  await combo(tab,"Use posts from").selectOption("papers");
  await combo(tab,"heading source").selectOption("content.title");
  await proof.getByRole("heading",{name:"Soil moisture after rainfall",exact:true}).waitFor();
  assert.equal(await byBlock(proof,"entry--title").count(),1);
  await shot(tab,"component-query");
  await button(tab,"Back to outline").click();
  await byBlock(proof,"headline").click();
  await section(tab,"Make reusable");
  await text(tab,"Component name").fill("masthead");
  await button(tab,"Add component").click();
  await byBlock(proof,"preview").waitFor();
  assert.equal(await combo(tab,"Edit layout").inputValue(),"component:masthead");
  await combo(tab,"Edit layout").selectOption("home");
  await byBlock(proof,"headline").waitFor();
  await button(tab,"Save design").click();
  await tab.getByRole("button",{name:"Save design",disabled:true}).waitFor();
}

export async function checkStudioLibrary({admin,page,base,tool,shot}){
  const original=await tool("get_blog_design");
  const {revision}=original;
  const draft=await tool("prepare_design",{input:{revision,changes:{studio}}});
  const operations=[{op:"set",surface:"components.entry",id:"title",changes:{css:{fontWeight:600}}}];
  const {candidateId}=await tool("prepare_design",{input:{revision,candidateId:draft.candidateId,operations}});
  const trace=await tool("explain_design_style",{candidateId,nodeId:"first--title",width:390,properties:["fontSize","fontWeight"]});
  assert.equal(trace.cascade["font-size"].computed,"21px");
  assert.equal(trace.cascade["font-weight"].computed,"600");
  const saved=await tool("publish_design",{input:{revision,candidateId}});
  const previous=(await tool("list_design_history")).history[0].id;
  const tab=await admin.context().newPage();
  tab.setDefaultTimeout(9500);
  try{
    const response=await page.goto(base+"/");
    assert.doesNotMatch(await response.text(),/Unpublished control|prop.heading/);
    await page.getByRole("link",{name:"Open manual"}).waitFor();
    await componentEditor(tab,base,shot);
    const updated=await tool("get_blog_design");
    assert.notEqual(updated.revision,saved.revision);
    assert.equal(updated.design.studio.queries.papers.contentType,"article");
    assert.equal(updated.design.studio.components.masthead.root.text,"Field reports");
    assert.equal(updated.design.studio.home.children[0].component,"masthead");
    assert.equal(updated.design.studio.components.entry.props.heading.default,"From the editor");
    await page.reload();
    await page.getByText("Only the second instance").waitFor();
    assert.equal(await byBlock(page,"first--title").textContent(),"Sampling in the forest");
    await page.getByRole("link",{name:"Open manual"}).click();
    await page.waitForURL(base+"/post/sampling");
  }catch(error){
    await shot(tab,"component-failure");
    throw error;
  }finally{
    await tab.close();
    const revision=(await tool("get_blog_design")).revision;
    await tool("restore_design",{input:{revision,id:previous}});
  }
  console.log("Passed shared component operations, typed inputs, slot editing, scoped preview selection and reusable queries.");
}
