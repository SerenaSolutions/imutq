"""IMUT-Q Receipt Checker — 1000-case battery through the real popup UI in Microsoft Edge."""
import asyncio, hashlib, json, random, statistics, sys, time, urllib.request
sys.path.insert(0, ".")
from cdp import CDP, extension_id, http_json

import os
EXT = os.environ.get("IMUTQ_EXT", "/app/conversations/6aade86c5d5b4135aeae65e1/imutq_chk/ext020")
PORT = os.environ.get("IMUTQ_PORT", "9222")
DENTRO = ["assinatura", "chave_publica", "hash_payload_canonico", "esquema"]


def payload_asssado(r):
    o = {k: v for k, v in r.items() if k not in DENTRO}
    if "versao_imutq" in o:
        o["versao_multiq"] = o.pop("versao_imutq")
    return o


def canon_hash(r):
    canon = json.dumps(payload_asssado(r), sort_keys=True, ensure_ascii=True)
    return hashlib.sha3_256(canon.encode()).hexdigest()


def recibo(i, **kw):
    r = {
        "esquema": "imutq/v2",
        "teste": f"teste-{i}",
        "provedor": "qbraid",
        "backend": "qbraid:qbraid:sim:qir-sv",
        "job_id": f"job-{i:05d}",
        "shots_pedido": 1024,
        "shots_efetivo": 1024,
        "veredito": random.choice(["1", "0", "REFUSED"]),
        "proveniencia": "simulador",
        "versao_imutq": "0.2.0",
        "chave_publica": "ab" * 32,
        "assinatura": "cd" * 64,
    }
    r.update(kw)
    r["hash_payload_canonico"] = canon_hash(r)
    return r


def build_cases():
    cases = []
    random.seed(20261202)

    # A. validos, hash correto (200)
    for i in range(200):
        r = recibo(i)
        cases.append(("A_valido", json.dumps(r), "VALIDO", r["veredito"]))

    # B. conteudo adulterado depois do hash (200)
    for i in range(200, 400):
        r = recibo(i)
        r["shots_efetivo"] = 2048
        cases.append(("B_adulterado", json.dumps(r), "INVALIDO", None))

    # C. hash em maiuscula (50)
    for i in range(400, 450):
        r = recibo(i)
        r["hash_payload_canonico"] = r["hash_payload_canonico"].upper()
        cases.append(("C_hash_maiusculo", json.dumps(r), "VALIDO", r["veredito"]))

    # D. campos ausentes (100)
    for i in range(450, 550):
        r = recibo(i)
        campo = random.choice(["teste", "provedor", "backend", "job_id", "proveniencia", "shots_pedido"])
        r.pop(campo, None)
        cases.append(("D_campo_ausente", json.dumps(r), "VALIDO", r["veredito"]))

    # E. JSON malformado (100)
    for i in range(550, 650):
        casos = ["{", "}", "[}", '{"a":}', '{"a": 1,,}', "nao e json", '{"teste": }',
                 '{"a": "b"', "[1,2,", '{"x": 01}', '{"x": .5}', '{"x": +1}']
        cases.append(("E_json_malformado", random.choice(casos) + f" #{i}", "ERRO", None))

    # F. vazio (30)
    for i in range(650, 680):
        cases.append(("F_vazio", random.choice(["", "   ", "\n", "\t\n "]), "ERRO", None))

    # G. unicode, acentos e emoji (100)
    for i in range(680, 780):
        r = recibo(i, teste=f"teste-ção-{i}-量子-🚀", proveniencia="simulação-ç", job_id=f"job-Ω-{i}")
        cases.append(("G_unicode", json.dumps(r), "VALIDO", r["veredito"]))

    # H. tentativa de injecao no conteudo (100)
    for i in range(780, 880):
        injecao = '"}; alert(' + str(i) + '); var x = "'
        r = recibo(i, teste='<script>alert(1)</script>', job_id=injecao,
                   proveniencia="</div><img src=x onerror=alert(1)>")
        cases.append(("H_injecao", json.dumps(r), "VALIDO", r["veredito"]))

    # I. payload grande (50)
    for i in range(880, 930):
        r = recibo(i, **{f"campo_extra_{j}": "x" * 120 for j in range(40)})
        cases.append(("I_grande", json.dumps(r), "VALIDO", r["veredito"]))

    # J. lote em array (50)
    for i in range(930, 980):
        lote = [recibo(i * 10 + k) for k in range(3)]
        cases.append(("J_lote", json.dumps(lote), "LOTE", len(lote)))

    # K. assinatura ausente / vazia (20)
    for i in range(980, 1000):
        r = recibo(i)
        r.pop("assinatura", None)
        r["hash_payload_canonico"] = canon_hash(r)
        cases.append(("K_sem_assinatura", json.dumps(r), "VALIDO", r["veredito"]))

    return cases


RUNNER = r"""
(async (cases) => {
  const ta = document.getElementById('in');
  const go = document.getElementById('go');
  const out = document.getElementById('out');
  const res = [];
  for (const c of cases) {
    const t0 = performance.now();
    ta.value = c.input;
    go.click();
    // espera o render assincrono do popup (WASM incluso)
    let esperou = 0;
    while (esperou < 60) {
      await new Promise(r => setTimeout(r, 10));
      esperou++;
      const txt = out.innerText || '';
      if (txt && txt.length > 0) {
        const estavel = out.dataset.last === txt;
        out.dataset.last = txt;
        if (estavel) break;
      }
    }
    const txt = (out.innerText || '').replace(/\s+/g, ' ').trim();
    const selo = out.querySelector('.selo');
    res.push({
      id: c.id,
      ms: Math.round((performance.now() - t0) * 100) / 100,
      selo: selo ? selo.textContent.trim() : null,
      seloClasse: selo ? selo.className : null,
      texto: txt.slice(0, 240),
      selos: out.querySelectorAll('.selo').length,
      scripts: document.querySelectorAll('#out script').length,
      erro: txt.startsWith('ERRO') || txt.includes('JSON invalido'),
    });
    out.innerHTML = '';
    out.dataset.last = '';
  }
  return res;
})(cases)
"""


async def main():
    cases = build_cases()
    assert len(cases) == 1000, len(cases)
    print(f"casos gerados: {len(cases)}")

    payload = [{"id": i, "input": c[1]} for i, c in enumerate(cases)]
    eid = extension_id(EXT)
    ver = json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json/version"))
    t_inicio = time.time()

    async with CDP(ver["webSocketDebuggerUrl"]) as c:
        t = await c.send("Target.createTarget", {"url": f"chrome-extension://{eid}/src/popup.html"})
        s = await c.send("Target.attachToTarget", {"targetId": t["targetId"], "flatten": True})
        sess = s["sessionId"]
        await asyncio.sleep(1.5)
        await c.evaluate("window.__erros=[]; window.addEventListener('error',e=>window.__erros.push(String(e.message)));", sess)
        results = await c.evaluate(f"const cases = {json.dumps(payload)}; {RUNNER}", sess)
        erros_js = await c.evaluate("window.__erros.slice(0,10)", sess)

    duracao = time.time() - t_inicio
    json.dump({"cases": cases, "results": results, "erros_js": erros_js, "duracao": duracao},
              open(os.environ.get("IMUTQ_OUT","resultados_1000.json"), "w"))
    print(f"executados: {len(results)} em {duracao:.1f}s | erros JS nao tratados: {erros_js}")
    return cases, results


if __name__ == "__main__":
    asyncio.run(main())
