// SPDX-License-Identifier: Apache-2.0
const $=id=>document.getElementById(id);
const inEl=$("in"), out=$("out"), botao=$("go");

inEl.addEventListener("dragover",e=>e.preventDefault());
inEl.addEventListener("drop",async e=>{
  e.preventDefault();
  const f=e.dataTransfer.files[0]; if(f) inEl.value=await f.text();
});

// Todo valor de recibo e dado de terceiro: entra como texto, nunca como markup.
function escHtml(v){
  return String(v).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}

function linha(k,v,mono){ return `<div class="row"><span class="k">${escHtml(k)}</span><span class="${mono?'mono':''}">${escHtml(v)}</span></div>`; }

// Quatro estados distintos, porque "nao verificada" e "invalida" nao sao a mesma coisa.
function statusAssinatura(codigo, temAssinatura, integro){
  if (!integro) return '<span style="color:#8b949e">nao verificada (conteudo invalido)</span>';
  if (!temAssinatura) return '<span style="color:#9e6a03;font-weight:700">AUSENTE</span>';
  if (codigo === 1) return '<span class="ok" style="color:#3fb950;font-weight:700">assinatura ML-DSA-44 CONFIRMADA</span>';
  if (codigo === 0) return '<span class="bad" style="color:#f85149;font-weight:700">ASSINATURA INVALIDA</span>';
  if (codigo === -1) return '<span class="bad">recibo ilegivel</span>';
  return '<span style="color:#8b949e">verificacao indisponivel (wasm)</span>';
}

async function render(recibos){
  out.style.display="block"; out.innerHTML="";
  for(const r of recibos){
    const c = {...r};
    const base = verificarRecibo(c, sha3_256);
    const temAssinatura = Boolean(c.assinatura);
    let codigo = null;
    if (base.integro) codigo = await verificarAssinatura(c);
    const selo = !base.integro ? '<span class="selo bad">INVALIDO</span>'
      : (base.veredito==="REFUSED" ? '<span class="selo ref">REFUSED</span>'
      : (base.veredito==="1" ? '<span class="selo ok">1</span>' : '<span class="selo ok">0</span>'));
    out.insertAdjacentHTML("beforeend", selo
      + linha("teste", base.teste) + linha("provedor", base.provedor)
      + linha("backend", base.backend) + linha("job_id", base.job_id, true)
      + linha("shots", base.shots) + linha("proveniencia", base.proveniencia)
      + linha("assinatura", "") + linha("hash", base.hash_calculado.slice(0,24)+"...", true)
      + `<div class="mono" style="margin-top:6px">${escHtml(base.mensagem)}</div>`);
    // a linha de assinatura e markup proprio (contem o selo colorido), por isso e inserida aqui
    const linhas = out.querySelectorAll(".row");
    const alvo = linhas[linhas.length-2];
    if (alvo) alvo.lastElementChild.innerHTML = statusAssinatura(codigo, temAssinatura, base.integro);
  }
}

$("go").addEventListener("click",async()=>{
  botao.disabled = true;
  out.style.display="none"; out.innerHTML="";
  try{
    const parsed=JSON.parse(inEl.value);
    const lista=Array.isArray(parsed)?parsed:(parsed.recibos||[parsed]);
    await render(lista);
    chrome.storage.local.set({ultimo: new Date().toISOString()});
  }catch(e){
    out.style.display="block";
    out.innerHTML='<span class="selo bad">ERRO</span>'
      + '<div style="margin-top:6px">JSON invalido. Cole um recibo em formato JSON.</div>'
      + `<div class="mono">${escHtml(e.message)}</div>`;
  }finally{
    botao.disabled = false;
  }
});
