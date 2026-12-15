import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { inspirationPals } from "../src/lib/studio-inspiration.ts";

// Uses real React and the production components, with a separate Vite entry and
// local-only service stubs. No app auth, Supabase instance, or AI endpoint loads.
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const root = fileURLToPath(new URL("../", import.meta.url));
let server;
let browser;
let origin;
let cacheDir;

const fixture = `
export const fixture = window.studioFixture = {
  memberships:window.initialMemberships || [{workspace_id:'workspace',role:'owner',workspaces:{name:'Isolated fixture'}}],
  workspaceReads:[],
  feedModes:[], inspiration:[], membershipError: false, insertError: false, responseError: false, responseDelay: 0,
  ideas: [], uploads: [], directionError: false, assets: [], campaigns: [], assetUpdateError: false, campaignOutput: null,
  delays: {}, inserts: [], recentMessages: [], microphoneCancels: 0, permissionDelay: 0,
  messages: [], mobile: [], settings:{workspace_id:'workspace',preferred_pal:'raquel'}, conversations: [
    {id:'a', workspace_id:'workspace', title:'Thread A', pal:'raquel', pal_profile_id:null, created_at:'2026-05-01', updated_at:'2026-05-01', archived:false, message_count:0},
    {id:'b', workspace_id:'workspace', title:'Thread B', pal:'kiana', pal_profile_id:null, created_at:'2026-05-01', updated_at:'2026-05-01', archived:false, message_count:0},
  ],
};
const session = {access_token:'fixture-only', user:{id:'member'}};
class Query {
  constructor(table) {this.table=table;this.filters={};this.operation='read';}
  select(){return this;} eq(key,value){this.filters[key]=value;return this;}
  order(){return this;} limit(){return this;} lt(){return this;}
  maybeSingle(){this.one=true;return this;} single(){this.one=true;return this;}
  in(key,values){this.allowed={key,values};return this;}
  insert(value){this.operation='insert';this.value=value;return this;}
  update(value){this.operation='update';this.value=value;return this;}
  async result(){
    const id=this.filters.id;
    if(fixture.delays[id]) await new Promise(resolve=>setTimeout(resolve,fixture.delays[id]));
    if(this.table==='workspace_members') {
      return fixture.membershipError ? {data:null,error:new Error('Membership unavailable')} : {data:fixture.memberships,error:null};
    }
    if(this.table==='profiles') return {data:{id:'member',full_name:'Test member'},error:null};
    if(this.table==='workspaces') {
      fixture.workspaceReads.push(id);
      const member=fixture.memberships.find(row=>row.workspace_id===id);
      return member ? {data:{id,name:member.workspaces.name},error:null} : {data:null,error:new Error('Not a member')};
    }
    if(this.table==='brand_profiles') return {data:{workspace_id:this.filters.workspace_id,business_name:'Fixture',description:'Video services for local businesses.'},error:null};
    if(this.table==='workspace_settings') {
      if(this.operation==='update') Object.assign(fixture.settings,this.value);
      return {data:{...fixture.settings,workspace_id:this.filters.workspace_id},error:null};
    }
    if(this.table==='workspace_subscriptions') return {data:null,error:null};
    if(this.table==='campaigns') {
      if(this.operation==='insert') {const row={id:'campaign-test',...this.value};fixture.campaigns.push(row);return {data:row,error:null};}
      return {data:[...fixture.campaigns],error:null};
    }
    if(this.table==='campaign_assets') {
      if(this.operation==='update') {if(fixture.assetUpdateError)return {data:null,error:new Error('Asset update failed')};const row=fixture.assets.find(row=>row.id===id);Object.assign(row,this.value);return {data:{...row},error:null};}
      return {data:fixture.assets.map(row=>({...row})),error:null};
    }
    if(this.table==='content_ideas') {
      if(this.operation==='insert') {const row={id:crypto.randomUUID(),status:'saved',...this.value};fixture.ideas.push(row);return {data:row,error:null};}
      if(this.operation==='update') {const row=fixture.ideas.find(row=>row.id===id);Object.assign(row,this.value);return {data:{...row},error:null};}
      return {data:[...fixture.ideas],error:null};
    }
    if(this.table==='conversations') {
      if(this.operation==='insert') {const row={id:crypto.randomUUID(),archived:false,message_count:0,...this.value};fixture.conversations.push(row);return {data:row,error:null};}
      if(this.operation==='update') {const row=fixture.conversations.find(row=>row.id===id);Object.assign(row,this.value);return {data:{...row},error:null};}
      const matches=fixture.conversations.filter(row=>Object.entries(this.filters).every(([key,val])=>row[key]===val));
      return {data:structuredClone(this.one ? matches[0] || null : matches),error:null};
    }
    if(this.table==='assistant_messages') {
      if(this.operation==='insert') {
        fixture.inserts.push(this.value);
        if(fixture.insertError) return {data:null,error:new Error('Storage unavailable')};
        const rows=this.value.map(row=>({id:crypto.randomUUID(),user_id:null,...row}));
        fixture.messages.push(...rows);return {data:rows,error:null};
      }
      const rows=fixture.messages.filter(row=>Object.entries(this.filters).every(([key,val])=>row[key]===val)
        && (!this.allowed || this.allowed.values.includes(row[this.allowed.key])));
      return {data:[...rows].reverse(),error:null};
    }
    return {data:[],error:null};
  }
  then(resolve,reject){return this.result().then(resolve,reject);}
}
function history({wid,thread_id,page_offset=0,page_size=200}){
  const thread=fixture.conversations.find(row=>row.workspace_id===wid && row.id===thread_id);
  if(!thread) throw new Error("Conversation unavailable");
  const ids=new Set(fixture.conversations.filter(row=>row.workspace_id===wid && row.pal===thread.pal
    && (row.pal_profile_id??null)===(thread.pal_profile_id??null) && (!row.archived || row.id===thread_id)).map(row=>row.id));
  return fixture.messages.filter(row=>row.workspace_id===wid && ids.has(row.conversation_id))
    .sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id))
    .slice(page_offset,page_offset+page_size);
}
async function rpc(name,args){
  if(name==='studio_pal_history') return {data:history(args),error:null};
  if(name!=='ensure_studio_pal_conversation') throw new Error('Unexpected RPC '+name);
  const matches=fixture.conversations.filter(row=>row.workspace_id===args.wid && row.pal===args.base_pal
    && (row.pal_profile_id??null)===(args.profile_id??null) && !row.archived);
  const existing=matches.sort((a,b)=>a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id))[0];
  if(existing) return {data:{...existing},error:null};
  const date=new Date().toISOString();
  const row={id:crypto.randomUUID(),workspace_id:args.wid,pal:args.base_pal,pal_profile_id:args.profile_id??null,
    created_at:date,updated_at:date,title:'With '+args.base_pal,archived:false,message_count:0};
  fixture.conversations.push(row);
  return {data:{...row},error:null};
}
export const supabase={rpc,channel:()=>({on(){return this},subscribe(){}}),removeChannel(){},from:table=>new Query(table),storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:"data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%221%22%20height=%221%22/%3E"},error:null}),upload:async(path,file)=>{fixture.uploads.push({path,name:file.name});return {data:{path},error:null};}})}, auth:{
  getSession:async()=>({data:{session},error:null}),
  onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),
}};
export const response={reply:'A saved response.',headline:'One useful direction',recommendations:[],memorySuggestions:[],keyPoints:[],followUps:[]};
const originalFetch=window.fetch.bind(window);
const replies = new Map();
window.fetch=async(url,options)=>{
  if(url==='/api/studio/brand-logo') return Response.json({url:null});
  if(url==='/api/studio/inspiration'){
    const input=JSON.parse(options.body);
    fixture.inspiration.push(input);
    return Response.json(input.action==='snapshot' ? fixture.snapshot ?? {ideas:[],slots:[],daily:[]} : {status:'idle'});
  }
  if(url!=='/api/studio/mobile') return originalFetch(url,options);
  const input=JSON.parse(options.body);
  fixture.mobile.push(input);
  if(options.headers.Authorization!=='Bearer '+session.access_token || input.version!==1
     || input.workspaceId!=='workspace' || !input.requestId)
    return Response.json({error:'Invalid lifecycle request'},{status:400});
  if(input.action==='replyStatus') return Response.json({state:'pending',progress:'reading'});
  if(input.action==='preparePalAction') return Response.json({proposal:{title:"A plan",body:"Our story"}});
  if(input.action==='applyPalAction') {
    if(fixture.actionPending) return Response.json({error:"Waiting for confirmation"},{status:409});
    return Response.json({status:"saved",id:crypto.randomUUID(),kind:input.actionKind,title:input.proposal.title});
  }
  if(input.action!=='reply') return Response.json({error:'Unexpected action'},{status:400});
  const thread=fixture.conversations.find(row=>row.id===input.conversationId && row.workspace_id===input.workspaceId);
  if(!thread) return Response.json({error:'Invalid thread'},{status:404});
  if(replies.has(input.requestId)) return Response.json(replies.get(input.requestId));
  fixture.recentMessages=history({wid:thread.workspace_id,thread_id:thread.id,page_size:11}).reverse();
  if(fixture.deferReply) await new Promise(resolve=>{ fixture.finishReply=resolve; });
  if(fixture.responseDelay) await new Promise(resolve=>setTimeout(resolve,fixture.responseDelay));
  if(fixture.responseError) return Response.json({error:'Response unavailable'},{status:422});
  const reply={response,originatingPal:{kind:"pal",pal:thread.pal,name:thread.pal}};
  replies.set(input.requestId,reply);
  return Response.json(reply);
};
export const getStudioTranscriptionStatus=async()=>({enabled:true,reason:''});
export const prepareStudioVoiceFile=async(file)=>file;
export const analyzeStudioContentSource=()=>{}, analyzeStudioWebsite=()=>{};
export const getStudioCreditSummary=async()=>null, createStudioCreditCheckout=async()=>({ok:false});
export async function loadStudioMemory(){return {entries:[],legacy:{},available:true};}
export const saveStudioMemory=()=>{},forgetStudioMemory=()=>{},forgetStudioLegacyMemory=()=>{},exportStudioMemory=()=>{};
export async function loadStudioRecovery(){return {customPals:[],posts:[],comments:[],reactions:[]};}
export const generateStudioPalAvatar=async()=>{},getStudioAssetImageUrl=async()=>"";
const unavailableRecovery=async()=>{throw new Error("Recovery action not supplied by this lifecycle fixture");};
export const saveStudioPalProfile=unavailableRecovery,selectStudioPalProfile=unavailableRecovery,
  uploadStudioPalAvatar=unavailableRecovery,resolveStudioPalAvatar=unavailableRecovery,
  generateStudioArtifact=unavailableRecovery,getStudioArtifactUrl=unavailableRecovery,
  createStudioFeedPost=unavailableRecovery,commentOnStudioFeed=unavailableRecovery,
  reactToStudioFeed=unavailableRecovery,
  linkStudioCampaignToConversation=unavailableRecovery,reviseStudioDocument=unavailableRecovery;
export async function refreshStudioPalFeed({data}){fixture.feedModes.push(data.mode);return {status:"deferred",reason:"Already current"};}
export async function generateStudioCampaign(){return {ok:true,output:fixture.campaignOutput};}
export async function generateContentDirections(){if(fixture.directionError)throw new Error("Directions unavailable");return {directions:[1,2,3].map(id=>({id:String(id),title:"Direction "+id,angle:"A useful angle",whyItWorks:"The audience needs an answer",lane:"evergreen",flavor:"business"}))};}
export async function startRecording(){
  if(fixture.permissionDelay) await new Promise(resolve=>setTimeout(resolve,fixture.permissionDelay));
  return {cancel(){fixture.microphoneCancels++},level:()=>0,stop:async()=>new Blob(['fixture'])};
}
`;

const entry = `
import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {StudioProvider,useStudio} from '@/components/studio/StudioProvider';
import {ComposerIntake} from '@/components/studio/ComposerIntake';
import {StudioAssistant} from '@/components/studio/StudioAssistant';
import {StudioPalInbox} from '@/components/studio/StudioPalInbox';
import {StudioIdeasBoard} from '@/components/studio/StudioIdeasBoard';
import {StudioFeed} from '@/components/studio/StudioFeed';
import {StudioInspirationProvider,StudioVisualIdeas,useExperience} from '@/components/studio/StudioInspiration';
import {createRootRoute,createRoute,createRouter,createMemoryHistory,RouterProvider,Outlet} from '@tanstack/react-router';
const rootRoute=createRootRoute({component:Outlet});
const indexRoute=createRoute({getParentRoute:()=>rootRoute,path:'/studio/conversations',validateSearch:search=>({prompt:search.prompt}),component:()=>indexRoute.useSearch().prompt ? <StudioAssistant/> : <StudioPalInbox/>});
const conversationRoute=createRoute({getParentRoute:()=>rootRoute,path:'/studio/conversations/$conversationId',component:()=> <StudioAssistant conversationId={conversationRoute.useParams().conversationId}/>});
const ideasRoute=createRoute({getParentRoute:()=>rootRoute,path:'/studio/ideas',component:StudioIdeasBoard});
const feedRoute=createRoute({getParentRoute:()=>rootRoute,path:'/studio/feed',component:StudioFeed});
function VisualIdeas(){
  window.inspirationApi=useExperience();
  return <StudioVisualIdeas compact/>;
}
const visualRoute=createRoute({getParentRoute:()=>rootRoute,path:'/studio/visual',component:()=> <StudioInspirationProvider><VisualIdeas/></StudioInspirationProvider>});
const createRouteFixture=createRoute({getParentRoute:()=>rootRoute,path:'/studio/create',validateSearch:search=>({idea:search.idea}),component:()=> <p>Creation workflow</p>});
const router=window.studioRouter=createRouter({routeTree:rootRoute.addChildren([indexRoute,conversationRoute,ideasRoute,visualRoute,feedRoute,createRouteFixture]),history:createMemoryHistory({initialEntries:['/studio/conversations']})});
import {fixture} from 'virtual:fixture';
function Capture(){
  const value=useStudio();
  const [recorderVisible,setRecorderVisible]=useState(false);
  const [assistantVisible,setAssistantVisible]=useState(false);
  const [files,setFiles]=useState([]);
  window.studioApi=value;
  window.showRecorder=setRecorderVisible;
  window.showAssistant=setAssistantVisible;
  return <>{assistantVisible && <RouterProvider router={router}/>}<output>{value.loading ? 'loading' : value.loadError ? 'error' : 'ready'}</output>
    {recorderVisible && <ComposerIntake transcriptionEnabled color='#3d1a66' conversationId={value.activeConversation?.id} attachments={files} onAttachmentsChange={setFiles} onTranscript={()=>{}}/>}
  </>;
}
createRoot(document.getElementById('root')).render(<StudioProvider><Capture/></StudioProvider>);
`;

before(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), "studio-lifecycle-"));
  server = await createServer({
    root,
    configFile: false,
    cacheDir,
    appType: "custom",
    plugins: [
      react(),
      {
        name: "studio-lifecycle-fixture",
        resolveId(id) {
          if (["virtual:fixture", "virtual:lifecycle-entry"].includes(id)) return `\0${id}`;
          if (
            [
              "@/lib/studio-server",
              "@/lib/studio-recovery-server",
              "@/lib/studio-memory-server",
              "@/lib/studio-credit-server",
              "@/lib/studio-transcription-server",
              "@/lib/supabase/client",
              "@/lib/audio-wav",
            ].includes(id)
          )
            return "\0virtual:fixture";
          if (id.startsWith("@/")) {
            const extension = /\.[a-z]+$/i.test(id)
              ? ""
              : id.includes("/components/")
                ? ".tsx"
                : ".ts";
            return `${root}src/${id.slice(2)}${extension}`;
          }
        },
        load(id) {
          if (id === "\0virtual:fixture") return fixture;
          if (id === "\0virtual:lifecycle-entry") return { code: entry, map: null };
        },
        transform(code, id) {
          if (id === "\0virtual:lifecycle-entry")
            return {
              code: require("typescript").transpileModule(code, {
                compilerOptions: { jsx: 4, module: 99, target: 99 },
              }).outputText,
              map: null,
            };
        },
        configureServer(vite) {
          vite.middlewares.use((request, response, next) => {
            if (request.url !== "/") return next();
            response.setHeader("Content-Type", "text/html");
            void vite
              .transformIndexHtml(
                "/",
                '<!doctype html><div id="root"></div><script type="module" src="/@id/__x00__virtual:lifecycle-entry"></script>',
              )
              .then((html) => response.end(html));
          });
        },
      },
    ],
    server: { host: "127.0.0.1", port: 0, watch: null },
    optimizeDeps: {
      include: [
        "react",
        "react-dom/client",
        "sonner",
        "lucide-react",
        "@tanstack/react-router",
        "motion/react",
        "react-markdown",
        "remark-gfm",
        "@radix-ui/react-dialog",
        "@radix-ui/react-dropdown-menu",
        "@radix-ui/react-slot",
        "class-variance-authority",
        "clsx",
        "tailwind-merge",
        "zod",
      ],
    },
  });
  await server.listen();
  origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({
    headless: true,
    ...(process.env.STUDIO_TEST_BROWSER ? { executablePath: process.env.STUDIO_TEST_BROWSER } : {}),
  });
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true });
});

async function pageForTest(setup) {
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (error) => console.error(error.message));
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  );
  if (setup) await page.addInitScript(setup);
  await page.goto(origin);
  await page.waitForFunction(() => window.studioApi && !window.studioApi.loading);
  return page;
}

test("a membership failure is recoverable and is never mistaken for new-workspace onboarding", async () => {
  const page = await pageForTest();
  await page.evaluate(async () => {
    window.studioFixture.membershipError = true;
    await window.studioApi.retryWorkspace();
  });
  assert.equal(await page.evaluate(() => Boolean(window.studioApi.loadError)), true);
  assert.equal(await page.evaluate(() => window.studioApi.loading), false);
  await page.evaluate(async () => {
    window.studioFixture.membershipError = false;
    await window.studioApi.retryWorkspace();
  });
  await page.waitForFunction(
    () => window.studioApi.loadError === null && window.studioApi.workspace?.id === "workspace",
  );
  await page.close();
});

test("business chooser ignores an inaccessible remembered business and loads only the selected membership", async () => {
  const page = await pageForTest(() => {
    window.initialMemberships = [
      { workspace_id: "workspace", role: "owner", workspaces: { name: "Isolated fixture" } },
      { workspace_id: "second", role: "member", workspaces: { name: "Second studio" } },
    ];
    localStorage.setItem("studio.business.v1:member", "former-business");
  });
  assert.deepEqual(
    await page.evaluate(() => ({
      choices: window.studioApi.businesses,
      selected: window.studioApi.workspace,
      error: window.studioApi.loadError,
      reads: window.studioFixture.workspaceReads,
      feedRuns: window.studioFixture.feedModes.length,
    })),
    {
      choices: [
        { id: "workspace", name: "Isolated fixture" },
        { id: "second", name: "Second studio" },
      ],
      selected: null,
      error: null,
      reads: [],
      feedRuns: 0,
    },
  );
  await assert.rejects(
    page.evaluate(() => window.studioApi.switchBusiness("former-business")),
    /Choose a business you belong to/,
  );
  await page.evaluate(async () => {
    window.studioFixture.conversations.push({
      ...window.studioFixture.conversations[0],
      id: "second-thread",
      workspace_id: "second",
      title: "Only this business",
    });
    await window.studioApi.switchBusiness("second");
    window.showAssistant(true);
  });
  await page.getByRole("link", { name: /Only this business/ }).waitFor();
  assert.deepEqual(
    await page.evaluate(() => ({
      selected: window.studioApi.workspace,
      brand: window.studioApi.brand.workspace_id,
      threads: window.studioApi.conversations.map((row) => row.id),
      reads: window.studioFixture.workspaceReads,
      tab: sessionStorage.getItem("studio.business.v1:member"),
      remembered: localStorage.getItem("studio.business.v1:member"),
    })),
    {
      selected: { id: "second", name: "Second studio" },
      brand: "second",
      threads: ["second-thread"],
      reads: ["second"],
      tab: "second",
      remembered: "second",
    },
  );
  await page.close();
});

test("model and storage failures roll back the optimistic row; retry stores one atomic exchange", async () => {
  const page = await pageForTest();
  await page.evaluate(() => window.studioApi.openConversation("a"));
  for (const failure of ["responseError", "insertError"]) {
    await page.evaluate(async (failure) => {
      window.studioFixture[failure] = true;
      try {
        await window.studioApi.askPal("A question for this thread", "raquel", "a");
      } catch {}
      window.studioFixture[failure] = false;
    }, failure);
    await page.waitForFunction(() => !window.studioApi.busy);
    assert.equal(await page.evaluate(() => window.studioApi.conversationMessages.length), 0);
    assert.equal(await page.evaluate(() => window.studioApi.assistantMessages.length), 0);
    assert.equal(await page.evaluate(() => window.studioFixture.messages.length), 0);
  }
  await page.evaluate(() => window.studioApi.askPal("A question for this thread", "raquel", "a"));
  await page.waitForFunction(() => window.studioApi.conversationMessages.length === 2);
  assert.deepEqual(
    await page.evaluate(() => window.studioFixture.messages.map((row) => row.role)),
    ["user", "assistant"],
  );
  assert.equal(await page.evaluate(() => window.studioFixture.inserts.at(-1).length), 2);
  const ids = await page.evaluate(() =>
    window.studioFixture.mobile
      .filter((request) => request.action === "reply")
      .map((request) => request.requestId),
  );
  assert.equal(ids.length, 3);
  assert.notEqual(ids[0], ids[1], "A definitive generation failure can start a new request");
  assert.equal(ids[1], ids[2], "Message write failure must reuse the previous generated reply");
  await page.close();
});

test("late thread reads cannot replace a newer selection; archiving cannot reopen a thread", async () => {
  const page = await pageForTest();
  await page.evaluate(async () => {
    window.studioFixture.delays.a = 80;
    await Promise.all([
      window.studioApi.openConversation("a"),
      window.studioApi.openConversation("b"),
    ]);
  });
  assert.equal(await page.evaluate(() => window.studioApi.activeConversation.id), "b");
  await page.evaluate(() => window.studioApi.archiveConversation("b"));
  await page.waitForFunction(() => window.studioApi.activeConversation === null);
  assert.equal(await page.evaluate(() => window.studioApi.conversationMessages.length), 0);
  const error = await page.evaluate(async () => {
    try {
      await window.studioApi.openConversation("b");
      return "";
    } catch (error) {
      return error.message;
    }
  });
  assert.match(error, /archived/);
  await page.close();
});

test("a response finishing in another thread never inserts its messages into the visible thread", async () => {
  const page = await pageForTest();
  await page.evaluate(() => window.studioApi.openConversation("a"));
  await page.evaluate(async () => {
    window.studioFixture.responseDelay = 80;
    const reply = window.studioApi.askPal("Keep this in A", "raquel", "a");
    await window.studioApi.openConversation("b");
    await reply;
  });
  assert.equal(await page.evaluate(() => window.studioApi.activeConversation.id), "b");
  assert.equal(await page.evaluate(() => window.studioApi.conversationMessages.length), 0);
  assert.deepEqual(
    await page.evaluate(() => window.studioFixture.messages.map((row) => row.conversation_id)),
    ["a", "a"],
  );
  await page.close();
});

test("progress polling references the pending reply and clears after saving", async () => {
  const page = await pageForTest();
  await page.evaluate(() => window.studioApi.openConversation("a"));
  await page.evaluate(() => {
    window.studioFixture.deferReply = true;
    window.pendingReply = window.studioApi.askPal("Research our topic", "raquel", "a");
  });
  await page.waitForFunction(
    () => window.studioApi.activeReply?.progress === "Reading sources and checking what’s useful…",
  );
  const requests = await page.evaluate(() => window.studioFixture.mobile);
  assert.equal(requests[0].action, "reply");
  assert.equal(requests[1].action, "replyStatus");
  assert.equal(requests[1].requestId, requests[0].requestId);
  await page.evaluate(async () => {
    window.studioFixture.finishReply();
    await window.pendingReply;
  });
  await page.waitForFunction(
    () => !window.studioApi.activeReply && window.studioApi.conversationMessages.length === 2,
  );
  await page.close();
});

test("the inbox groups open history, pages older messages and changes Pals without relabelling the source", async () => {
  const page = await pageForTest();
  await page.evaluate(async () => {
    const { conversations, messages } = window.studioFixture;
    const canonical = conversations[0];
    conversations.push(
      { ...canonical, id: "legacy", created_at: "2026-05-02" },
      { ...canonical, id: "archived", archived: true },
      { ...canonical, id: "custom", pal_profile_id: "custom-profile" },
      { ...canonical, id: "outside", workspace_id: "another-business" },
    );
    for (let i = 0; i < 35; i++)
      messages.push({
        id: "message-" + i,
        role: "user",
        body: "Question " + i,
        pal: "raquel",
        metadata: {},
        workspace_id: "workspace",
        conversation_id: i % 2 === 0 ? "a" : "legacy",
        created_at: new Date(Date.UTC(2026, 5, 1, 0, i)).toISOString(),
      });
    for (const id of ["archived", "custom", "outside", "b"])
      messages.push({
        ...messages.at(-1),
        id: "other-" + id,
        body: "Separate " + id,
        conversation_id: id,
        workspace_id: id === "outside" ? "another-business" : "workspace",
      });
    await window.studioApi.refresh();
    window.showAssistant(true);
  });
  const chat = page.getByRole("link", { name: /^Raquel/ });
  await chat.first().waitFor();
  assert.equal(await chat.count(), 1);
  await chat.click();
  await page.waitForFunction(
    () =>
      window.studioApi.activeConversation?.id === "a" &&
      window.studioApi.conversationMessages.length === 30,
  );
  await page.getByRole("button", { name: "Load earlier messages" }).click();
  await page.waitForFunction(() => !window.studioApi.hasOlderMessages);
  assert.deepEqual(
    await page.evaluate(() => window.studioApi.conversationMessages.map((row) => row.id)),
    Array.from({ length: 35 }, (_, index) => "message-" + index),
  );
  await page.getByRole("textbox", { name: "Message Raquel" }).fill("Keep this with Raquel");
  await page.getByRole("button", { name: "Change Pal, currently Raquel" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Kiana/ }).click();
  await page.waitForFunction(() => window.studioApi.activeConversation?.id === "b");
  assert.equal(await page.getByRole("textbox", { name: "Message Kiana" }).inputValue(), "");
  assert.deepEqual(
    await page.evaluate(() => window.studioApi.conversationMessages.map((row) => row.id)),
    ["other-b"],
  );
  assert.equal(
    await page.evaluate(() => window.studioFixture.conversations.find((row) => row.id === "a").pal),
    "raquel",
  );
  await page.getByRole("button", { name: "All Pal conversations" }).click();
  await page.getByRole("button", { name: "Open chat with Raquel" }).click();
  await page.waitForFunction(() => window.studioApi.activeConversation?.id === "a");
  assert.equal(
    await page.getByRole("textbox", { name: "Message Raquel" }).inputValue(),
    "Keep this with Raquel",
  );
  assert.equal(await page.evaluate(() => window.studioFixture.conversations.length), 6);
  await page.close();
});

test("calendar proposals stay editable and retry the same confirmed payload on reopen", async () => {
  const page = await pageForTest();
  await page.evaluate(() => window.showAssistant(true));
  await page.getByRole("button", { name: "Open chat with Kiana" }).click();
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Plan a post").click();
  await button("Use our latest discussion").click();
  await button("Prepare with Kiana").click();
  await page.getByRole("textbox", { name: "Title" }).fill("Edited plan");
  await page.getByRole("combobox").selectOption("LinkedIn");
  await page.getByLabel(/Planned date/).fill("2027-02-14T12:15");
  assert.ok(await button("Add to calendar").isDisabled());
  await page.getByRole("checkbox", { name: /Use this channel/ }).check();
  await page.evaluate(() => {
    window.studioFixture.actionPending = true;
  });
  await button("Add to calendar").click();
  await button("Retry request").waitFor();
  await button("Close").click();
  await page.evaluate(() => {
    window.studioFixture.actionPending = false;
  });
  await button("Plan a post").click();
  await button("Retry request").click();
  await page.getByText("Open planned date").waitFor();
  const requests = await page.evaluate(() => window.studioFixture.mobile);
  assert.deepEqual(
    requests.map((row) => row.action),
    ["preparePalAction", "applyPalAction", "applyPalAction"],
  );
  assert.equal(requests[1].conversationId, "b");
  assert.equal(requests[1].proposal.title, "Edited plan");
  assert.equal(requests[1].proposal.channel, "LinkedIn");
  assert.notEqual(requests[0].requestId, requests[1].requestId);
  assert.deepEqual(requests[1], requests[2]);
  await page.close();
});

test("microphone capture is canceled both on leaving and after a late permission result", async () => {
  const page = await pageForTest();
  await page.evaluate(() => window.showRecorder(true));
  await page.getByRole("button", { name: "Record a voice note" }).click();
  await page.getByRole("button", { name: "Stop recording" }).waitFor();
  await page.evaluate(() => window.showRecorder(false));
  await page.waitForFunction(() => window.studioFixture.microphoneCancels === 1);
  await page.evaluate(() => {
    window.studioFixture.permissionDelay = 100;
    window.showRecorder(true);
  });
  await page.getByRole("button", { name: "Record a voice note" }).click();
  await page.evaluate(() => window.showRecorder(false));
  await page.waitForFunction(() => window.studioFixture.microphoneCancels === 2);
  await page.close();
});

test("first send gets a resumable URL and a failed send preserves its draft and attachments across route remount", async () => {
  const page = await pageForTest();
  await page.evaluate(() => {
    window.studioFixture.responseError = true;
    window.showAssistant(true);
  });
  await page.evaluate(() =>
    window.studioRouter.navigate({
      to: "/studio/conversations",
      search: { prompt: "First question" },
    }),
  );
  const composer = page.getByRole("textbox", { name: /Message / });
  await composer.fill("Keep my question ready to retry");
  await page.evaluate(() =>
    window.studioApi.setConversationDrafts((current) => ({
      ...current,
      new: {
        text: "Keep my question ready to retry",
        files: [
          {
            attachment: {
              id: "file-a",
              label: "notes.pdf",
              kind: "document",
              byte_size: 120,
              summary: "Notes",
            },
            text: "My supporting notes.",
          },
        ],
      },
    })),
  );
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await page.waitForFunction(
    () =>
      window.studioRouter.state.location.pathname !== "/studio/conversations" &&
      !window.studioApi.busy,
  );
  await page.waitForFunction(
    () => document.querySelector("textarea")?.value === "Keep my question ready to retry",
  );
  assert.equal(await page.getByText("notes.pdf", { exact: true }).count(), 1);
  assert.equal(await page.evaluate(() => window.studioApi.conversationMessages.length), 0);
  assert.match(
    await page.evaluate(() => window.studioRouter.state.location.pathname),
    /^\/studio\/conversations\/[a-z0-9-]+$/,
  );
  await page.close();
});

test("new prompts reset conversation identity; archive moves the URL away from the archived thread", async () => {
  const page = await pageForTest();
  await page.evaluate(() => window.showAssistant(true));
  await page.getByRole("heading", { name: "Conversations" }).waitFor();
  await page.evaluate(() =>
    window.studioRouter.navigate({
      to: "/studio/conversations/$conversationId",
      params: { conversationId: "a" },
    }),
  );
  await page.waitForFunction(() => window.studioApi.activeConversation?.id === "a");
  await page.getByRole("button", { name: "Open conversation history", exact: true }).click();
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await page.waitForFunction(
    () =>
      window.studioApi.activeConversation === null &&
      window.studioRouter.state.location.pathname === "/studio/conversations",
  );
  assert.equal(
    await page.evaluate(
      () => window.studioFixture.conversations.find((row) => row.id === "a").archived,
    ),
    true,
  );
  await page.evaluate(() =>
    window.studioRouter.navigate({
      to: "/studio/conversations",
      search: { prompt: "Use the new starting prompt" },
    }),
  );
  await page.waitForFunction(
    () => document.querySelector("textarea")?.value === "Use the new starting prompt",
  );
  assert.equal(await page.evaluate(() => window.studioApi.activeConversation), null);
  await page.close();
});

test("standalone idea capture survives direction failure and retries without creating duplicate ideas", async () => {
  const page = await pageForTest();
  await page.evaluate(async () => {
    window.studioFixture.directionError = true;
    window.showAssistant(true);
    await window.studioRouter.navigate({ to: "/studio/ideas" });
  });
  await page
    .getByLabel("Your idea", { exact: true })
    .fill("Answer the questions customers ask before buying.");
  await page.getByRole("button", { name: "Find directions", exact: true }).click();
  await page.getByText("Your idea is saved. Directions aren’t ready yet.").waitFor();
  assert.equal(await page.evaluate(() => window.studioFixture.ideas.length), 1);
  assert.equal(await page.getByLabel("Your idea", { exact: true }).inputValue(), "");
  await page.evaluate(() => (window.studioFixture.directionError = false));
  await page.getByRole("button", { name: "Try directions again" }).click();
  await page.getByRole("link", { name: "Use this direction" }).first().waitFor();
  assert.equal(await page.evaluate(() => window.studioFixture.ideas.length), 1);
  await page.getByRole("link", { name: "Use this direction" }).first().click();
  await page.waitForFunction(
    () => window.studioRouter.state.location.pathname === "/studio/create",
  );
  assert.match(
    await page.evaluate(() => window.studioRouter.state.location.search.idea),
    /Direction 1[\s\S]*customers ask/,
  );
  await page.close();
});

test("standalone link and image capture retain their source metadata and support category changes", async () => {
  const page = await pageForTest();
  await page.evaluate(async () => {
    window.showAssistant(true);
    await window.studioRouter.navigate({ to: "/studio/ideas" });
  });
  await page.getByRole("button", { name: "link", exact: true }).click();
  await page.getByLabel("Source link", { exact: true }).fill("https://example.com/source");
  await page.getByLabel("Your idea", { exact: true }).fill("A source worth saving for later.");
  await page.getByRole("button", { name: "Save source", exact: true }).click();
  await page.waitForFunction(() => window.studioFixture.ideas.length === 1);
  assert.equal(
    await page.evaluate(() => window.studioFixture.ideas[0].source_url),
    "https://example.com/source",
  );
  await page.getByRole("button", { name: "image", exact: true }).click();
  await page.getByLabel("Source image", { exact: true }).setInputFiles({
    name: "reference.png",
    mimeType: "image/png",
    buffer: Buffer.from("fixture image"),
  });
  await page
    .getByLabel("Your idea", { exact: true })
    .fill("Use this reference to explain our process.");
  await page.getByRole("button", { name: "Save source", exact: true }).click();
  await page.waitForFunction(() => window.studioFixture.ideas.length === 2);
  const image = await page.evaluate(() =>
    window.studioFixture.ideas.find((idea) => idea.source_type === "image"),
  );
  assert.match(image.source_media_path, /workspace\/idea-sources\/.*reference.png/);
  await page.getByRole("combobox").first().selectOption("reel");
  await page.waitForFunction(() => window.studioApi.ideas[0].primary_lane === "reel");
  await page.getByRole("button", { name: "reel", exact: true }).click();
  assert.equal(
    await page
      .getByRole("heading", { name: "Use this reference to explain our process.", exact: true })
      .count(),
    1,
  );
  await page.close();
});

test("asset edits keep the persisted platform post and cached campaign synchronized only after success", async () => {
  const page = await pageForTest();
  await page.evaluate(async () => {
    const post = {
      id: "native-post",
      platform: "linkedin",
      format: "document",
      title: "Original title",
      hook: "Keep the hook",
      body: "Original body",
      callToAction: "Keep the CTA",
      hashtags: ["context"],
      nativeFeature: "A useful question",
      publishNotes: "Keep the notes",
      slides: [],
      poll: null,
      quiz: null,
    };
    window.studioFixture.assets = [
      {
        id: "asset-test",
        campaign_id: "campaign-test",
        workspace_id: "workspace",
        kind: "platform_post",
        title: post.title,
        content: post.body,
        metadata: { ...post },
        status: "draft",
        sort_order: 70,
      },
    ];
    window.studioFixture.campaignOutput = {
      platformPosts: [{ ...post }],
      anchor: { script: "Unrelated anchor content" },
    };
    await window.studioApi.createCampaign({
      title: "Test campaign",
      goal: "Test",
      topic: "Test",
      offer: "",
      audience: "",
      anchorFormat: "authority_video",
      depth: "strategic",
    });
  });
  await page.waitForFunction(
    () => window.studioApi.assets.length === 1 && window.studioApi.campaignOutputs["campaign-test"],
  );
  await page.evaluate(async () => {
    window.studioFixture.assetUpdateError = true;
    try {
      await window.studioApi.updateAsset("asset-test", { content: "Failed body" });
    } catch {}
  });
  assert.equal(await page.evaluate(() => window.studioApi.assets[0].content), "Original body");
  assert.equal(
    await page.evaluate(
      () => window.studioApi.campaignOutputs["campaign-test"].platformPosts[0].body,
    ),
    "Original body",
  );
  await page.evaluate(async () => {
    window.studioFixture.assetUpdateError = false;
    await window.studioApi.updateAsset("asset-test", {
      content: "Edited in the library",
      title: "Updated title",
    });
  });
  await page.waitForFunction(
    () =>
      window.studioApi.campaignOutputs["campaign-test"].platformPosts[0].body ===
      "Edited in the library",
  );
  const result = await page.evaluate(() => ({
    saved: window.studioFixture.assets[0],
    cached: window.studioApi.campaignOutputs["campaign-test"],
  }));
  assert.equal(result.saved.content, result.saved.metadata.body);
  assert.equal(result.saved.title, result.saved.metadata.title);
  assert.equal(result.saved.metadata.hook, "Keep the hook");
  assert.equal(result.cached.platformPosts[0].callToAction, "Keep the CTA");
  assert.deepEqual(result.cached.platformPosts[0].hashtags, ["context"]);
  assert.equal(result.cached.anchor.script, "Unrelated anchor content");
  await page.close();
});

test("plain script edits persist an override while retaining structured metadata; rich edits clear the override", async () => {
  const page = await pageForTest();
  await page.evaluate(async () => {
    window.studioFixture.assets = [
      {
        id: "anchor-test",
        campaign_id: "campaign-test",
        workspace_id: "workspace",
        kind: "anchor_script",
        title: "Original anchor",
        content: "Original script",
        metadata: { hook: "Original hook", scenes: [{ beat: "Open", spoken: "Original scene" }] },
        status: "draft",
        sort_order: 0,
      },
    ];
    await window.studioApi.refresh();
  });
  await page.waitForFunction(() => window.studioApi.assets.length === 1);
  await page.evaluate(() =>
    window.studioApi.updateAsset("anchor-test", { content: "The complete edited script." }),
  );
  const saved = await page.evaluate(() => window.studioFixture.assets[0]);
  assert.equal(saved.content, "The complete edited script.");
  assert.equal(saved.metadata.studioTextOverride, true);
  assert.equal(saved.metadata.scenes[0].spoken, "Original scene");
  await page.evaluate(() => window.studioApi.refresh());
  await page.waitForFunction(() => !window.studioApi.loading);
  assert.equal(
    await page.evaluate(() => window.studioApi.assets[0].metadata.studioTextOverride),
    true,
  );
  await page.evaluate(() =>
    window.studioApi.updateAsset("anchor-test", {
      content: "A deliberate rich edit",
      metadata: { hook: "New hook", scenes: [{ beat: "Open", spoken: "New scene" }] },
    }),
  );
  assert.equal(
    await page.evaluate(() => window.studioFixture.assets[0].metadata.studioTextOverride),
    undefined,
  );
  assert.equal(
    await page.evaluate(() => window.studioFixture.assets[0].metadata.scenes[0].spoken),
    "New scene",
  );
  await page.close();
});

test("workspace visits and retries load saved discussions until the member requests a refresh", async () => {
  const page = await pageForTest();
  assert.deepEqual(await page.evaluate(() => window.studioFixture.feedModes), []);
  await page.evaluate(async () => {
    await window.studioApi.retryWorkspace();
    await window.studioApi.refresh();
    window.showAssistant(true);
    await window.studioRouter.navigate({ to: "/studio/feed" });
  });
  const refresh = page.getByRole("button", { name: "Refresh Pal ideas" });
  await refresh.waitFor();
  assert.deepEqual(await page.evaluate(() => window.studioFixture.feedModes), []);
  await refresh.click();
  await page.waitForFunction(
    () => window.studioFixture.feedModes.length && !window.studioApi.feedGenerating,
  );
  assert.deepEqual(await page.evaluate(() => window.studioFixture.feedModes), ["manual"]);
  assert.equal(await page.evaluate(() => window.studioApi.feedGenerating), false);
  assert.equal(await page.evaluate(() => window.studioApi.feedGenerationError), null);
  await page.close();
});

test("opening Studio, planning and giving feedback leave idea generation to the Prepare button", async () => {
  const page = await pageForTest();
  await page.evaluate(async () => {
    window.showAssistant(true);
    await window.studioRouter.navigate({ to: "/studio/visual" });
  });
  const today = page.getByRole("button", { name: "Prepare today’s ideas" });
  await today.waitFor();
  const actions = () => page.evaluate(() => window.studioFixture.inspiration.map((r) => r.action));
  assert.deepEqual(await actions(), ["snapshot"]);
  await today.click();
  await page.waitForFunction(
    () =>
      window.studioFixture.inspiration.some((r) => r.action === "prepare") &&
      !window.inspirationApi.busy,
  );
  const requests = () =>
    page.evaluate(() =>
      window.studioFixture.inspiration
        .filter((r) => r.action === "prepare")
        .map(({ workspaceId, daily, requested }) => ({ workspaceId, daily, requested })),
    );
  const edition = { workspaceId: "workspace", daily: true, requested: true };
  assert.deepEqual(await requests(), [edition]);

  // All eight slots still have visible artwork while two replacements are pending.
  await page.evaluate(async (pals) => {
    const ideas = pals.map((pal) => ({
      id: pal,
      pal,
      body: { title: pal, hook: "Hello", minutes: 10 },
      created_at: "2026-12-15",
      suggested_date: "2026-12-15",
    }));
    const slots = pals.map((pal, index) => ({ pal, current_id: pal, needs_refill: index < 2 }));
    window.studioFixture.snapshot = { ideas, daily: ideas, slots };
    await window.inspirationApi.mutate({ action: "save", id: pals[0], planned: true });
    await window.inspirationApi.mutate({ action: "feedback", id: pals[1], vote: -1 });
  }, inspirationPals);
  await page.waitForFunction(() => window.inspirationApi.snapshot.slots.length > 0);
  assert.deepEqual(
    (await actions()).filter((a) => a !== "snapshot"),
    ["prepare", "save", "feedback"],
  );
  await page.getByRole("button", { name: /^Prepare / }).click();
  await page.waitForFunction(
    () =>
      window.studioFixture.inspiration.filter((r) => r.action === "prepare").length >= 2 &&
      !window.inspirationApi.busy,
  );
  assert.deepEqual(await requests(), [edition, { ...edition, daily: false }]);
  assert.ok(
    await page.evaluate(() =>
      window.studioFixture.inspiration.every((r) => r.action === "prepare" || !("requested" in r)),
    ),
  );
  await page.close();
});

test("iPhone answers retain their byline, follow-ups and quotes across a mobile browser refresh", async () => {
  const page = await pageForTest();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    window.studioFixture.messages.push({
      id: "ios-1",
      role: "assistant",
      body: "Start with a garden tour.",
      pal: "kiana",
      workspace_id: "workspace",
      conversation_id: "b",
      created_at: "2026-06-15T12:00:00Z",
      metadata: {
        reply: "Start with a garden tour.",
        author: { name: "Studio guide", pal: "kiana" },
        followUps: ["What shots do I need?"],
      },
    });
    window.showAssistant(true);
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Open chat with Kiana").click();
  await page.getByText("Studio guide", { exact: true }).waitFor();
  assert.ok(await button("Talk out loud with Kiana").isVisible());
  await button("Reply").click();
  assert.ok(await button("Send message").isDisabled());
  await button("What shots do I need?").click();
  const composer = page.getByRole("textbox", { name: "Message Kiana" });
  assert.equal((await composer.inputValue()).trim(), "What shots do I need?");
  await page.waitForFunction(() =>
    sessionStorage.getItem("studio.composers.v1:member:workspace")?.includes("What shots"),
  );
  await page.reload();
  await page.waitForFunction(() => window.studioApi && !window.studioApi.loading);
  await page.evaluate(() => window.showAssistant(true));
  await button("Open chat with Kiana").click();
  await button("Remove quoted message").click();
  assert.equal((await composer.inputValue()).trim(), "What shots do I need?");
  await button("Send message").click();
  await page.waitForFunction(() => window.studioFixture.messages.length === 2);
  assert.equal(
    await page.evaluate(() => window.studioFixture.messages[0].body),
    "What shots do I need?",
  );
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("studio.composers.v1:member:workspace")),
    null,
  );
  await page.close();
});
