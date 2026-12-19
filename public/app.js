const API_BASE = "https://enrai.web.id/v1";
const $ = (id) => document.getElementById(id);
const state = { mode: localStorage.getItem("enrai_mode") || "global", models: [], messages: [], busy: false, temperature: 0.7, maxTokens: 2048 };
const STORE_KEY = "enrai_chat_history_v1";

function getPrivateKey(){ return $("rememberKey").checked ? localStorage.getItem("enrai_private_key") || "" : sessionStorage.getItem("enrai_private_key") || ""; }
function setStatus(text){ $("settingsStatus").textContent = text; }
function setMode(mode){
  state.mode = mode;
  document.querySelectorAll(".mode-option").forEach(b=>b.classList.toggle("active",b.dataset.mode===mode));
  $("globalPanel").classList.toggle("hidden",mode!=="global");
  $("privatePanel").classList.toggle("hidden",mode!=="private");
  $("modeBadge").textContent = mode==="global" ? "GLOBAL API" : "PRIVATE API";
}
function openSettings(){ $("settingsOverlay").classList.remove("hidden"); $("privateKey").value=getPrivateKey(); $("temperature").value=state.temperature; $("tempValue").textContent=state.temperature; $("maxTokens").value=state.maxTokens; setMode(state.mode); }
function closeSettings(){ $("settingsOverlay").classList.add("hidden"); }
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function markdown(text){
  let s=escapeHtml(text);
  s=s.replace(/```([\w-]*)\n?([\s\S]*?)```/g,(_,lang,code)=>`<pre><code>${code.trim()}</code></pre>`);
  s=s.replace(/`([^`]+)`/g,"<code>$1</code>");
  s=s.replace(/^### (.*)$/gm,"<h3>$1</h3>").replace(/^## (.*)$/gm,"<h2>$1</h2>").replace(/^# (.*)$/gm,"<h1>$1</h1>");
  s=s.replace(/\*\*(.*?)\*\*/g,"<strong>$1</strong>").replace(/\*(.*?)\*/g,"<em>$1</em>");
  s=s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,'<a href="$2" target="_blank" rel="noopener">$1</a>');
  s=s.replace(/^(?:-|\*) (.*)$/gm,"• $1");
  return s.split(/\n{2,}/).map(p=>p.startsWith("<pre>")||p.startsWith("<h")?p:`<p>${p.replace(/\n/g,"<br>")}</p>`).join("");
}
function renderMessages(){
  $("messages").innerHTML=state.messages.map((m,i)=>`<article class="message ${m.role}"><div class="msg-avatar">${m.role==="user"?"U":"✦"}</div><div class="msg-content">${m.role==="user"?escapeHtml(m.content).replace(/\n/g,"<br>"):markdown(m.content)}${m.role==="assistant"?`<div class="msg-actions"><button data-copy="${i}">Copy</button></div>`:""}</div></article>`).join("");
  $("messages").querySelectorAll("[data-copy]").forEach(b=>b.addEventListener("click",()=>navigator.clipboard?.writeText(state.messages[Number(b.dataset.copy)].content)));
  $("welcome").classList.toggle("hidden",state.messages.length>0);
  $("chatArea").scrollTop=$("chatArea").scrollHeight;
}
function saveHistory(){try{localStorage.setItem(STORE_KEY,JSON.stringify(state.messages.slice(-80)));}catch(e){}}
function loadHistory(){try{const x=JSON.parse(localStorage.getItem(STORE_KEY)||"[]");if(Array.isArray(x))state.messages=x;}catch(e){}renderMessages();}
function addMessage(role,content){state.messages.push({role,content});renderMessages();saveHistory();}
async function requestModels(){
  const headers={};
  let url="/api/models";
  if(state.mode==="private"){
    const key=getPrivateKey(); if(!key){renderModelOptions([]);return;}
    url=API_BASE+"/models";headers.Authorization="Bearer "+key;
  }
  try{
    const r=await fetch(url,{headers});const data=await r.json();
    if(!r.ok)throw new Error(data.error?.message||data.message||"Could not load models");
    state.models=data.data||data.models||[];
    renderModelOptions(state.models);
  }catch(e){renderModelOptions([]);console.warn(e.message);}
}
function renderModelOptions(models){
  const select=$("modelSelect");
  if(!models.length){select.innerHTML='<option value="">No models available</option>';return;}
  select.innerHTML=models.map(m=>`<option value="${escapeHtml(m.id)}">${escapeHtml(m.id)}</option>`).join("");
}

async function sendMessage(text){
  text = text.trim();
  if(state.busy || !text) return;

  if(state.mode === "private" && !getPrivateKey()){
    openSettings();
    setStatus("Enter your private API key first.");
    return;
  }

  // Tampilkan pesan pengguna langsung
  addMessage("user", text);

  state.busy = true;
  $("sendBtn").disabled = true;
  $("typing").classList.remove("hidden");

  const assistant = {role:"assistant", content:""};
  state.messages.push(assistant);
  renderMessages();
  saveHistory();

  try {
    if(!$("modelSelect").value){
      await requestModels();
    }

    const model = $("modelSelect").value;
    if(!model) throw new Error("Model belum tersedia. Periksa API key dan koneksi.");

    const messages = state.messages
      .filter(m => m !== assistant)
      .map(m => ({role:m.role, content:m.content}));

    const body = {
      model,
      messages,
      temperature: state.temperature,
      max_tokens: state.maxTokens,
      stream: true
    };

    const url = state.mode === "global"
      ? "/api/chat"
      : API_BASE + "/chat/completions";

    const headers = {"Content-Type":"application/json"};

    if(state.mode === "private"){
      headers.Authorization = "Bearer " + getPrivateKey();
    }

    const response = await fetch(url, {
      method:"POST",
      headers,
      body:JSON.stringify(body)
    });

    if(!response.ok){
      const detail = await response.text();
      throw new Error(detail || "HTTP " + response.status);
    }

    if(!response.body) throw new Error("Response stream tidak tersedia.");

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while(true){
      const {value, done} = await reader.read();
      if(done) break;

      buffer += decoder.decode(value, {stream:true});
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for(const line of lines){
        if(!line.startsWith("data:")) continue;

        const raw = line.slice(5).trim();
        if(!raw || raw === "[DONE]") continue;

        try{
          const chunk = JSON.parse(raw);
          const delta = chunk.choices?.[0]?.delta?.content;

          if(typeof delta === "string"){
            assistant.content += delta;
            renderMessages();
          }
        }catch(e){}
      }
    }

    if(!assistant.content){
      assistant.content = "Model mengirim respons kosong.";
    }

  }catch(e){
    assistant.content = "**Request failed**\n\n" + e.message;
  }finally{
    $("typing").classList.add("hidden");
    state.busy = false;
    $("sendBtn").disabled = false;
    renderMessages();
    saveHistory();
    $("promptInput").focus();
  }
}
    if(!assistant.content)assistant.content="The model returned an empty response.";
  }catch(e){assistant.content="**Request failed**\n\n"+e.message+"\n\nCheck your API key, selected model, and Vercel deployment settings."; }
  finally{$("typing").classList.add("hidden");state.busy=false;$("sendBtn").disabled=false;renderMessages();saveHistory();$("promptInput").focus();}
}
$("chatForm").addEventListener("submit",e=>{e.preventDefault();const v=$("promptInput").value;$("promptInput").value="";$("promptInput").style.height="auto";sendMessage(v);});
$("promptInput").addEventListener("input",e=>{e.target.style.height="auto";e.target.style.height=Math.min(e.target.scrollHeight,170)+"px";});
$("promptInput").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();$("chatForm").requestSubmit();}});
$("newChat").addEventListener("click",()=>{state.messages=[];renderMessages();saveHistory();$("sidebar").classList.remove("open");});
document.querySelectorAll(".suggestion").forEach(b=>b.addEventListener("click",()=>sendMessage(b.dataset.prompt)));
$("openSettings").addEventListener("click",openSettings);$("topSettings").addEventListener("click",openSettings);$("closeSettings").addEventListener("click",closeSettings);
$("settingsOverlay").addEventListener("click",e=>{if(e.target===$("settingsOverlay"))closeSettings();});
document.querySelectorAll(".mode-option").forEach(b=>b.addEventListener("click",()=>setMode(b.dataset.mode)));
$("temperature").addEventListener("input",e=>$("tempValue").textContent=e.target.value);
$("saveSettings").addEventListener("click",()=>{
  const key=$("privateKey").value.trim();
  if(state.mode==="private"&&!key){setStatus("Please enter your API key.");return;}
  if($("rememberKey").checked){localStorage.setItem("enrai_private_key",key);sessionStorage.removeItem("enrai_private_key");}
  else{sessionStorage.setItem("enrai_private_key",key);localStorage.removeItem("enrai_private_key");}
  state.temperature=Number($("temperature").value);state.maxTokens=Math.max(1,Math.min(16384,Number($("maxTokens").value)||2048));
  localStorage.setItem("enrai_mode",state.mode);setStatus("Settings saved.");requestModels();
});
$("mobileMenu").addEventListener("click",()=>$("sidebar").classList.toggle("open"));
$("sidebar").addEventListener("click",e=>{if(e.target.closest(".history-item"))$("sidebar").classList.remove("open");});
$("rememberKey").checked=localStorage.getItem("enrai_private_key")!==null;
setMode(state.mode);loadHistory();requestModels();
if(state.mode==="private"&&!getPrivateKey())openSettings();
