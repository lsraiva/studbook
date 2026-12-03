#!/usr/bin/env node
/**
 * The operator's panel of the League, in words. Reads the JSON of /api/metrics on stdin and
 * prints what the plan asks to be looked at:
 *
 *   fly ssh console -a studbook -C "wget -qO- http://127.0.0.1:8080/api/metrics" | node tools/league-report.mjs
 *
 * It asks nothing of the server and changes nothing. A figure with nothing behind it prints as
 * "sem dados", never as zero.
 */
const USD = 0.01; // the study's convention for reading $STUD, not a price

export function leagueReport(metrics) {
  const league = metrics?.league;
  if (!league) return "A Liga não está ligada neste servidor (sem dados da Liga em /api/metrics).";
  const n = (v) => (v === null || v === undefined ? "sem dados" : new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(v));
  const pct = (v) => (v === null || v === undefined ? "sem dados" : `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(v * 100)}%`);
  const stud = (v) => (v === null || v === undefined ? "sem dados" : `${n(v)} $STUD (cerca de US$ ${new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v * USD)})`);
  const block = (title, r) => [
    `${title} (${n(r.daysRecorded)} de ${n(r.days)} dias com registro)`,
    `  Jogadores que correram: ${n(r.players.active)}`,
    `  Largadas pedidas: ${n(r.starts.asked)} · realizadas: ${n(r.starts.run)} (${pct(r.starts.runRate)}) · perdidas: ${n(r.starts.lost)}`,
    `  Reuniões corridas: ${n(r.meetings.run)} · canceladas com inscritos: ${n(r.meetings.calledOff)} (${pct(r.meetings.calledOffRate)}) · sem nenhum inscrito: ${n(r.meetings.empty)}`,
    `  Jogadores por corrida: ${n(r.playersPerRace)}`,
    `  Por jogador, só inscrições e prêmios: gasto médio ${stud(r.players.feesMean)} · prêmio médio ${stud(r.players.prizesMean)} · resultado médio ${stud(r.players.resultMean)}`,
    `  Jogadores no positivo (inscrições e prêmios): ${pct(r.players.aheadRate)}`,
  ].join("\n");
  const gate = league.last30;
  const pass = (ok) => (ok === null ? "sem dados" : ok ? "cumprido" : "não cumprido");
  return [
    `Painel da Liga · ${metrics.at ?? ""}`,
    "",
    block("Hoje", league.today),
    "",
    block("Últimos 7 dias", league.last7),
    "",
    block("Últimos 30 dias", league.last30),
    "",
    "Desde o começo, contando tudo (registro, baia, serviços, inscrições, prêmios, aluguel recebido, haras), sem a torneira de teste",
    `  Jogadores que movimentaram $STUD: ${n(league.allTime.players)} · resultado médio: ${stud(league.allTime.resultMean)} · no positivo: ${pct(league.allTime.aheadRate)}`,
    "",
    `Agora: ${n(league.now.registered)} cavalos registrados · ${n(league.now.stallsPaid)} com baia paga · ${n(league.now.entriesHeld)} inscrições em aberto`,
    "",
    "Critério do plano para sair da Fase 1 (últimos 30 dias)",
    `  Largadas realizadas acima de 95% das pedidas: ${pct(gate.starts.runRate)} · ${pass(gate.starts.runRate === null ? null : gate.starts.runRate > 0.95)}`,
    `  Menos de 20% das reuniões canceladas: ${pct(gate.meetings.calledOffRate)} · ${pass(gate.meetings.calledOffRate === null ? null : gate.meetings.calledOffRate < 0.2)}`,
    gate.daysRecorded < 30 ? `  Atenção: só ${n(gate.daysRecorded)} dias têm registro; o livro diário começou na 0.83.` : "",
  ].filter((line) => line !== "").join("\n").replace(/\n(Hoje|Últimos|Desde|Agora|Critério)/g, "\n\n$1");
}

if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("tools/league-report.mjs")) {
  let raw = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) raw += chunk;
  const start = raw.indexOf("{");
  if (start < 0) { console.error("Nenhum JSON na entrada. Passe a resposta de /api/metrics."); process.exit(1); }
  console.log(leagueReport(JSON.parse(raw.slice(start))));
}
