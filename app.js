const CORES = ["#c2413b", "#b0561a", "#2563b8", "#23804a", "#8a5a2b", "#0f7c86", "#7044b0", "#b83280", "#5b7416", "#4f5f8f"];
const PADRAO = ["Português", "Redação", "Matemática", "Ciências", "História", "Geografia", "Inglês", "Arte", "Educação Física", "Ensino Religioso"];
const COLUNAS = {
  Disciplinas: ["Disciplina"],
  Materiais: ["Disciplina", "Trimestre", "Avaliação", "Título", "Tipo", "Link", "Observação", "Estudado"],
  Notas: ["Disciplina", "Trimestre", "A1 Prova", "A1 Trabalhos", "A2 Prova", "A2 Trabalhos", "A3 Coordenação"],
};
const CHAVE = "estudos7:" + PLANILHA_ID;
const $ = (id) => document.getElementById(id);

let dados = { Disciplinas: PADRAO.map((d) => ({ Disciplina: d })), Materiais: [], Notas: [] };
let trimestreAtual = 1;
try {
  dados = JSON.parse(localStorage.getItem(CHAVE)) || dados;
  trimestreAtual = Number(localStorage.getItem("estudos7:trimestre")) || 1;
} catch { /* sem armazenamento local, segue com o padrão */ }

const simples = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
const slug = (v) => simples(v).replace(/[^a-z0-9]+/g, "-");
const trimestreDe = (linha) => parseInt(linha.Trimestre, 10);

function el(tag, props = {}, ...filhos) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k === "cor") n.style.setProperty("--cor", v);
    else n.setAttribute(k, v);
  }
  n.append(...filhos.filter((f) => f != null));
  return n;
}

// Lê uma aba pela API pública de visualização do Google, que responde como script.
let contador = 0;
function lerAba(aba) {
  return new Promise((ok, falha) => {
    const nome = "respostaPlanilha" + ++contador;
    const script = document.createElement("script");
    const fim = (acao, valor) => {
      clearTimeout(prazo);
      window[nome] = () => {}; // uma resposta atrasada não deve causar erro
      script.remove();
      acao(valor);
    };
    const prazo = setTimeout(() => fim(falha, new Error("tempo esgotado")), 15000);
    window[nome] = (r) => {
      if (r.status === "error") return fim(falha, new Error("acesso negado"));
      const titulos = r.table.cols.map((c) => c.label.trim());
      // Se a aba não existe, o Google devolve a primeira aba sem avisar.
      const falta = COLUNAS[aba].find((c) => !titulos.includes(c));
      if (falta) return fim(falha, new Error(`falta a coluna "${falta}" na aba "${aba}"`));
      fim(ok, r.table.rows.map((l) => Object.fromEntries(
        COLUNAS[aba].map((c) => {
          const celula = l.c[titulos.indexOf(c)];
          return [c, celula?.v ?? null];
        })
      )).filter((l) => l.Disciplina));
    };
    script.onerror = () => fim(falha, new Error("sem conexão"));
    script.src = `https://docs.google.com/spreadsheets/d/${PLANILHA_ID}/gviz/tq?headers=1&sheet=${encodeURIComponent(aba)}&tqx=out:json;responseHandler:${nome}&_=${Date.now()}`;
    document.head.append(script);
  });
}

async function atualizar() {
  const botao = $("atualizar");
  botao.disabled = true;
  botao.textContent = "Atualizando";
  try {
    const abas = Object.keys(COLUNAS);
    const lidas = await Promise.all(abas.map(lerAba));
    dados = Object.fromEntries(abas.map((a, i) => [a, lidas[i]]));
    try { localStorage.setItem(CHAVE, JSON.stringify(dados)); } catch { /* opcional */ }
    $("aviso").hidden = true;
    desenhar();
  } catch (e) {
    $("aviso").textContent = `Não foi possível ler a planilha (${e.message}). O site mostra os últimos dados salvos neste aparelho, se houver. Confira se a planilha está compartilhada com "Qualquer pessoa com o link".`;
    $("aviso").hidden = false;
  }
  botao.disabled = false;
  botao.textContent = "Atualizar";
}

function valor(v) {
  if (v == null || String(v).trim() === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function numero(v) {
  const n = valor(v);
  return n == null ? null : n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

// Nota da A1 ou da A2. Sem a nota da prova, a avaliação ainda não tem nota.
function notaAvaliacao(notas, nome) {
  const prova = valor(notas[nome + " Prova"]);
  const trabalhos = valor(notas[nome + " Trabalhos"]);
  if (prova == null || trabalhos == null || REGRA_AVALIACAO === "prova") return prova;
  return REGRA_AVALIACAO === "media" ? (prova + trabalhos) / 2 : prova + trabalhos;
}

// Média do trimestre: só aparece quando as três notas existem.
function mediaTrimestre(notas) {
  const tres = [notaAvaliacao(notas, "A1"), notaAvaliacao(notas, "A2"), valor(notas["A3 Coordenação"])];
  return tres.includes(null) ? null : tres.reduce((a, b) => a + b) / 3;
}

const notasDe = (disciplina, tri) =>
  dados.Notas.find((n) => simples(n.Disciplina) === simples(disciplina) && trimestreDe(n) === tri) || {};

function campoNota(rotulo, nota) {
  const n = numero(nota);
  return el("div", {}, el("dt", {}, rotulo), el("dd", { class: n ? null : "vazia" }, n || "Sem nota"));
}

function itemMaterial(m) {
  const link = /^https?:\/\//i.test(String(m.Link ?? "").trim()) ? String(m.Link).trim() : null;
  const titulo = String(m["Título"] || link || "Material sem título");
  const feito = simples(m.Estudado) === "sim";
  const detalhe = [m.Tipo, m["Observação"]].filter(Boolean).join(" · ");
  return el("li", {},
    link ? el("a", { class: "titulo", href: link, target: "_blank", rel: "noopener noreferrer" }, titulo)
         : el("span", { class: "titulo" }, titulo),
    detalhe ? el("p", {}, detalhe) : null,
    feito ? el("p", { class: "feito" }, "✓ Estudado") : null);
}

function cartaoAvaliacao(nome, disciplina, tri, notas) {
  const itens = dados.Materiais.filter((m) =>
    simples(m.Disciplina) === simples(disciplina) && trimestreDe(m) === tri && simples(m["Avaliação"]) === simples(nome));
  const total = numero(notaAvaliacao(notas, nome));
  return el("section", { class: "cartao" },
    el("div", { class: "cabeca" }, el("h2", {}, nome), total ? el("strong", {}, `Nota ${total}`) : null),
    el("dl", { class: "notas" },
      campoNota("Prova", notas[nome + " Prova"]),
      campoNota("Trabalhos", notas[nome + " Trabalhos"])),
    el("h3", {}, "Material de estudo"),
    itens.length ? el("ul", { class: "materiais" }, ...itens.map(itemMaterial))
                 : el("p", { class: "nada" }, `Nenhum material para a ${nome} ainda. Adicione na aba Materiais da planilha.`));
}

function paginaDisciplina(d, tri) {
  const notas = notasDe(d.nome, tri);
  const a3 = numero(notas["A3 Coordenação"]);
  const media = numero(mediaTrimestre(notas));
  return [
    el("h1", {}, d.nome),
    seletor(tri, (t) => `#/${d.slug}/${t}`),
    el("div", { class: "avaliacoes" },
      cartaoAvaliacao("A1", d.nome, tri, notas),
      cartaoAvaliacao("A2", d.nome, tri, notas),
      el("section", { class: "cartao a3" },
        el("div", {}, el("h2", {}, "A3"), el("p", { class: "sub" }, "Nota da coordenação")),
        el("strong", { class: a3 ? null : "vazia" }, a3 || "Sem nota")),
      el("section", { class: "cartao a3 media" },
        el("div", {}, el("h2", {}, "Média do trimestre"), el("p", { class: "sub" }, "(A1 + A2 + A3) ÷ 3")),
        el("strong", { class: media ? null : "vazia" }, media || "Faltam notas"))),
  ];
}

const seletor = (tri, destino) =>
  el("nav", { class: "trimestres", "aria-label": "Trimestres" },
    ...[1, 2, 3].map((t) => el("a", { href: destino(t), "aria-current": t === tri ? "page" : null }, `${t}º trimestre`)));

function paginaInicio(lista, tri) {
  const linha = (d) => {
    const n = notasDe(d.nome, tri);
    const materiais = dados.Materiais.filter((m) => simples(m.Disciplina) === simples(d.nome) && trimestreDe(m) === tri);
    const feitos = materiais.filter((m) => simples(m.Estudado) === "sim").length;
    const celula = (v) => { const x = numero(v); return el("td", { class: x ? null : "vazia" }, x || "–"); };
    return el("tr", {},
      el("th", { scope: "row" }, el("a", { href: `#/${d.slug}/${tri}`, cor: d.cor }, d.nome)),
      ...COLUNAS.Notas.slice(2).map((c) => celula(n[c])),
      celula(mediaTrimestre(n)),
      el("td", { class: materiais.length ? null : "vazia" }, materiais.length ? `${feitos} de ${materiais.length}` : "–"));
  };
  const th = (t, attrs = {}) => el("th", { scope: "col", ...attrs }, t);
  return [
    el("h1", {}, "Notas e materiais"),
    el("p", { class: "sub" }, "Escolha o trimestre ou abra uma disciplina."),
    seletor(tri, (t) => `#/inicio/${t}`),
    el("div", { class: "rolagem", tabindex: "0", role: "region", "aria-label": "Tabela de notas" },
      el("table", {},
        el("thead", {},
          el("tr", {}, th("Disciplina", { rowspan: 2 }), th("A1", { colspan: 2, scope: "colgroup" }), th("A2", { colspan: 2, scope: "colgroup" }), th("A3", { scope: "colgroup" }), th("Média", { rowspan: 2 }), th("Materiais")),
          el("tr", {}, th("Prova"), th("Trabalhos"), th("Prova"), th("Trabalhos"), th("Coordenação"), th("estudados"))),
        el("tbody", {}, ...lista.map(linha)))),
  ];
}

function desenhar() {
  const lista = dados.Disciplinas.map((d, i) => {
    const nome = String(d.Disciplina).trim();
    return { nome, slug: slug(nome), cor: CORES[i % CORES.length] };
  });
  const [, parte = "", t] = location.hash.split("/");
  if (["1", "2", "3"].includes(t)) trimestreAtual = Number(t);
  try { localStorage.setItem("estudos7:trimestre", trimestreAtual); } catch { /* opcional */ }
  const atual = lista.find((d) => d.slug === parte);

  $("abas").replaceChildren(
    el("a", { href: `#/inicio/${trimestreAtual}`, cor: "#8492ab", "aria-current": atual ? null : "page" }, "Início"),
    ...lista.map((d) => el("a", { href: `#/${d.slug}/${trimestreAtual}`, cor: d.cor, "aria-current": d === atual ? "page" : null }, d.nome)));
  const abas = $("abas"), ativa = abas.querySelector("[aria-current]");
  abas.scrollLeft = ativa.offsetLeft - (abas.clientWidth - ativa.offsetWidth) / 2;

  const main = $("conteudo");
  main.style.setProperty("--cor", atual ? atual.cor : "#22304a");
  main.replaceChildren(...(atual ? paginaDisciplina(atual, trimestreAtual) : paginaInicio(lista, trimestreAtual)));
  document.title = (atual ? atual.nome + " | " : "") + "Estudos do 7º ano";
}

$("planilha").href = `https://docs.google.com/spreadsheets/d/${PLANILHA_ID}/edit`;
$("atualizar").addEventListener("click", atualizar);
window.addEventListener("hashchange", () => { desenhar(); $("conteudo").focus({ preventScroll: true }); });
desenhar();
atualizar();
