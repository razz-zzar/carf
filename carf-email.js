/* OPS CARF — envio por email, comum a todas as apps.
   Regras dos telemóveis que este ficheiro respeita:
   - a partilha só abre se for pedida logo no toque: os ficheiros têm de estar prontos ANTES (preparar ao abrir a janela);
   - o assunto copia-se antes de abrir a partilha (depois a página perde o foco e o telemóvel recusa a cópia);
   - o Android não partilha .xlsx (vai CSV); o iPhone aceita o Excel formatado;
   - se a partilha for recusada, o toque seguinte abre o email já escrito e descarrega os ficheiros para anexar. */
(function () {
  "use strict";
  const UA = navigator.userAgent || "";
  const IOS = /iP(hone|ad|od)/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
  const WINDOWS = /Windows/.test(UA);
  const MAX_LIGACAO = 1900; /* o Windows não abre ligações mailto: com mais de ~2000 caracteres */
  const MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

  /* Caracteres invisíveis (ex. dos leitores de códigos) estragam o Excel e as ligações */
  const semControlo = t => String(t == null ? "" : t).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF]/g, "");
  function saudacao() { const h = new Date().getHours(); return h < 13 ? "Bom dia" : h < 20 ? "Boa tarde" : "Boa noite"; }
  /* "a@x.pt; b@x.pt" → ["a@x.pt","b@x.pt"], sem repetidos */
  const enderecos = t => [...new Set(String(t || "").split(/[,;\s]+/).filter(Boolean))];
  const encEnd = t => enderecos(t).map(e => encodeURIComponent(e).replace(/%40/g, "@")).join(",");

  /* Configuração do armazém mais recente (a gestão pode ter mudado os emails com a app aberta) */
  const config = () => ((window.SJT && SJT.sessao()) || {}).config || {};

  function ligacao({ para, cc, assunto, corpo }) {
    const fazer = c => "mailto:" + encEnd(para) + "?" + [
      encEnd(cc) && "cc=" + encEnd(cc),
      "subject=" + encodeURIComponent(semControlo(assunto).replace(/\s+/g, " ")),
      c && "body=" + encodeURIComponent(semControlo(c).replace(/\r?\n/g, "\r\n")) /* a norma pede CRLF */
    ].filter(Boolean).join("&");
    let href = fazer(corpo), cortado = false;
    if (WINDOWS && href.length > MAX_LIGACAO && corpo) {
      cortado = true;
      const fim = "\n[…] O texto completo está copiado: apague este e cole-o aqui.";
      const letras = Array.from(corpo); /* por letras inteiras, para não partir emojis */
      while (letras.length && (href = fazer(letras.join("") + fim)).length > MAX_LIGACAO) letras.splice(-20);
    }
    return { href, cortado };
  }

  /* Copia texto. Primeiro da forma imediata, que fica feita antes de a partilha abrir */
  function copiar(t) {
    try {
      const antes = document.activeElement, a = document.createElement("textarea");
      a.value = t; a.setAttribute("readonly", ""); a.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
      (document.querySelector("dialog[open]") || document.body).appendChild(a);
      a.focus({ preventScroll: true }); a.select(); a.setSelectionRange(0, t.length);
      const ok = document.execCommand("copy"); a.remove();
      if (antes && antes.focus) antes.focus({ preventScroll: true });
      if (ok) return Promise.resolve(true);
    } catch (e) {}
    try { return navigator.clipboard.writeText(t).then(() => true, () => false); } catch (e) { return Promise.resolve(false); }
  }

  function descarregar(blob, nome) {
    const u = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = u; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  }
  /* Abre o email já escrito; os ficheiros (File) são descarregados para anexar à mão */
  function abrirMailto(m, ficheiros) {
    const { href, cortado } = ligacao(m), fs = ficheiros || [];
    if (cortado) copiar(m.corpo);
    const abrir = () => { const a = document.createElement("a"); a.href = href; document.body.appendChild(a); a.click(); a.remove(); };
    fs.forEach((f, i) => { if (i) setTimeout(() => descarregar(f, f.name), i * 200); else descarregar(f, f.name); });
    if (fs.length) setTimeout(abrir, 300 + fs.length * 200); else abrir();
    return { cortado };
  }
  function podePartilhar(fs) {
    try { return fs.length > 0 && !!(navigator.share && navigator.canShare && navigator.canShare({ files: fs })); } catch (e) { return false; }
  }
  /* Envia. Chamar diretamente no toque, com tudo pronto:
     m = { assunto, corpo, para, cc, partilhar: [File], anexar: [File], copiarAntes?: () => Promise<bool>, corpoSemCopia? }
     Devolve { modo: "partilha" | "mailto" | "cancelado" | "recusado", copiado, cortado } */
  async function enviar(m) {
    let pc = m.copiarAntes ? m.copiarAntes() : copiar(m.assunto), copiado = null;
    pc = Promise.resolve(pc).catch(() => false);
    if (m.copiarAntes && !IOS) {
      /* a imagem demora uns instantes a copiar: espera um pouco, sem passar o tempo que o toque é válido */
      copiado = await Promise.race([pc, new Promise(r => setTimeout(() => r(false), 1500))]);
    }
    const corpo = m.copiarAntes && copiado === false && m.corpoSemCopia ? m.corpoSemCopia : m.corpo;
    if (!m.recusada && podePartilhar(m.partilhar || [])) {
      const d = { title: m.assunto, files: m.partilhar }; if (corpo) d.text = corpo;
      let erro = null;
      try { await navigator.share(d); } catch (e) { erro = e || new Error("erro"); }
      if (copiado === null) copiado = await pc;
      if (!erro) return { modo: "partilha", copiado };
      if (erro.name === "AbortError") return { modo: "cancelado", copiado };
      m.recusada = true; /* no próximo toque vai pelo email normal */
      return { modo: "recusado", copiado };
    }
    if (copiado === null && m.copiarAntes) copiado = await pc;
    const r = abrirMailto({ ...m, corpo }, m.anexar);
    return { modo: "mailto", copiado: copiado === null ? await pc : copiado, cortado: r.cortado };
  }
  const RECUSADO = "O telemóvel não deixou partilhar o ficheiro. Carregue outra vez no botão: o email abre já escrito e o ficheiro fica em Transferências, para o anexar.";

  window.CARF_EMAIL = { IOS, MIME_XLSX, saudacao, enderecos, config, ligacao, copiar, descarregar, abrirMailto, enviar, semControlo, RECUSADO };

  /* Ao abrir a app vai buscar os emails e as listas atuais do armazém */
  if (window.SJT && SJT.sessao()) SJT.atualizarSessao();
})();
