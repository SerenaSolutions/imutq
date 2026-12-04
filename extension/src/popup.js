// SPDX-License-Identifier: Apache-2.0
const $ = (id) => document.getElementById(id);
const inEl = $("in"), out = $("out"), botao = $("go");

// Textos: i18n.js define T. Se ele faltar, os rotulos em portugues seguem valendo.
const T = (typeof TEXTOS !== "undefined" && typeof navigator !== "undefined")
  ? (TEXTOS[(navigator.language || "pt").slice(0, 2)] || TEXTOS.pt || TEXTOS.en)
  : null;
const txt = (chave, padrao) => (T && T[chave]) || padrao;

inEl.addEventListener("dragover", (e) => e.preventDefault());
inEl.addEventListener("drop", async (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (f) inEl.value = await f.text();
});

// Todo valor de recibo e dado de terceiro: entra como texto, nunca como markup.
function escHtml(v) {
  return String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function linha(k, v, mono) {
  return `<div class="row"><span class="k">${escHtml(k)}</span><span class="${mono ? "mono" : ""}">${escHtml(v)}</span></div>`;
}

// Quatro estados distintos, porque "nao verificada" e "invalida" nao sao a mesma coisa.
function statusAssinatura(codigo, temAssinatura, integro) {
  if (!integro) return '<span style="color:#8b949e">' + escHtml(txt("sigNaoVerificada", "nao verificada (conteudo invalido)")) + "</span>";
  if (!temAssinatura) return '<span style="color:#9e6a03;font-weight:700">' + escHtml(txt("sigAusente", "AUSENTE")) + "</span>";
  if (codigo === 1) return '<span class="ok" style="color:#3fb950;font-weight:700">' + escHtml(txt("sigOk", "assinatura ML-DSA-44 CONFIRMADA")) + "</span>";
  if (codigo === 0) return '<span class="bad" style="color:#f85149;font-weight:700">' + escHtml(txt("sigBad", "ASSINATURA INVALIDA")) + "</span>";
  if (codigo === -1) return '<span class="bad">' + escHtml(txt("sigIlegivel", "recibo ilegivel")) + "</span>";
  return '<span style="color:#8b949e">' + escHtml(txt("sigSemWasm", "verificacao indisponivel (wasm)")) + "</span>";
}

function seloDe(base) {
  if (!base.integro) return '<span class="selo bad">' + escHtml(txt("invalido", "INVALIDO")) + "</span>";
  if (base.veredito === "REFUSED") return '<span class="selo ref">REFUSED</span>';
  return base.veredito === "1" ? '<span class="selo ok">1</span>' : '<span class="selo ok">0</span>';
}

async function render(recibos) {
  out.style.display = "block";
  out.innerHTML = "";
  const campos = (T && T.campos) || {};
  let integros = 0;

  for (const r of recibos) {
    const c = { ...r };
    const base = verificarRecibo(c, sha3_256);
    const temAssinatura = Boolean(c.assinatura);
    let codigo = null;
    if (base.integro) {
      codigo = await verificarAssinatura(c);
      integros += 1;
    }
    out.insertAdjacentHTML(
      "beforeend",
      seloDe(base) +
        linha(campos.teste || "teste", base.teste) +
        linha(campos.provedor || "provedor", base.provedor) +
        linha(campos.backend || "backend", base.backend) +
        linha(campos.job_id || "job_id", base.job_id, true) +
        linha(campos.shots || "shots", base.shots) +
        linha(campos.proveniencia || "proveniencia", base.proveniencia) +
        linha(campos.assinatura || "assinatura", "") +
        linha(campos.hash || "hash", String(base.hash_calculado).slice(0, 24) + "...", true) +
        `<div class="mono" style="margin-top:6px">${escHtml(base.mensagem)}</div>`
    );
    // a linha de assinatura e markup proprio (contem o selo colorido), por isso e preenchida aqui
    const linhas = out.querySelectorAll(".row");
    const alvo = linhas[linhas.length - 2];
    if (alvo) alvo.lastElementChild.innerHTML = statusAssinatura(codigo, temAssinatura, base.integro);
  }

  // resumo do lote, para nao virar parede de blocos iguais
  if (recibos.length > 1) {
    const resumo = document.createElement("div");
    resumo.className = "sub";
    resumo.style.marginTop = "8px";
    const montar = (T && typeof T.lote === "function") ? T.lote(integros, recibos.length) : recibos.length + " recibos — " + integros + " integro(s)";
    resumo.textContent = montar;
    out.appendChild(resumo);
  }
}

// Rodape: ultima verificacao, versao e legenda dos vereditos.
async function pintarRodape() {
  const legenda = $("legenda");
  if (legenda) legenda.textContent = txt("legenda", "1 = oracao balanceado detectado, 0 = constante, REFUSED = recusa declarada (nao e erro)");

  const versao = $("versao");
  if (versao && chrome.runtime && chrome.runtime.getManifest) versao.textContent = "v" + chrome.runtime.getManifest().version;

  const alvo = $("ultima");
  if (!alvo) return;
  const rotulo = txt("ultima", "Ultima verificacao");
  chrome.storage.local.get(["ultimo"], (d) => {
    const quando = d && d.ultimo ? new Date(d.ultimo).toLocaleString(navigator.language || "pt-BR") : txt("nunca", "nenhuma ainda");
    alvo.textContent = rotulo + ": " + quando;
  });
}

function aplicarTextos() {
  const mapa = { titulo: ["titulo", "IMUT-Q"], sub: ["sub", "Verificador de recibo — Serena Solutions"], dica: ["dica", ""], rotulo: ["rotulo", "Recibo JSON"] };
  for (const [chave, [id, padrao]] of Object.entries(mapa)) {
    const el = $(id);
    if (!el) continue;
    const valor = txt(chave, padrao);
    if (chave === "dica") el.placeholder = txt("dica", valor);
    else el.textContent = valor;
  }
  if (inEl) inEl.placeholder = txt("dica", inEl.placeholder);
  if (botao) botao.textContent = txt("botao", "Verificar");
  const priv = $("link-privacidade");
  if (priv) priv.textContent = txt("privacidade", "Privacidade");
}

aplicarTextos();
pintarRodape();

botao.addEventListener("click", async () => {
  botao.disabled = true;
  out.style.display = "none";
  out.innerHTML = "";
  try {
    const parsed = JSON.parse(inEl.value);
    const lista = Array.isArray(parsed) ? parsed : parsed.recibos || [parsed];
    await render(lista);
    chrome.storage.local.set({ ultimo: new Date().toISOString() }, pintarRodape);
  } catch (e) {
    out.style.display = "block";
    out.innerHTML =
      '<span class="selo bad">' + escHtml(txt("erro", "ERRO")) + "</span>" +
      '<div style="margin-top:6px">' + escHtml(txt("jsonRuim", "JSON invalido: ") ) + "cole um recibo em formato JSON.</div>" +
      `<div class="mono">${escHtml(e.message)}</div>`;
  } finally {
    botao.disabled = false;
  }
});
