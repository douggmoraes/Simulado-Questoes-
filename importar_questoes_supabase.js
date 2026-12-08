/**
 * PREPARAÇÃO SEGURA DO BANCO DE QUESTÕES
 *
 * Este arquivo apenas reproduz o banco que o próprio site monta.
 * NÃO conecta ao Supabase e NÃO grava, altera ou apaga dados.
 *
 * Requisito: Node.js 18+
 * Uso: node importar_questoes_supabase.js
 *
 * O resultado mostra as quantidades reais por matéria e valida os dados.
 * Não coloque chaves do Supabase neste arquivo.
 */

import fs from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import path from "node:path";

const htmlPath = fileURLToPath(new URL("./index.html", import.meta.url));
const html = fs.readFileSync(htmlPath, "utf8");

function buildSiteBank(source) {
  const anchor = source.indexOf("const DISCIPLINE_META");
  if (anchor < 0) throw new Error("Não encontrei DISCIPLINE_META no index.html.");

  const scriptStart = source.lastIndexOf("<script", anchor);
  const openingTagEnd = source.indexOf(">", scriptStart);
  const builderEnd = source.indexOf("function updateBankBadges", anchor);

  if (scriptStart < 0 || openingTagEnd < 0 || builderEnd < 0) {
    throw new Error("Não consegui localizar o bloco principal do banco de questões.");
  }

  // Executa somente o bloco que declara e monta o banco, sem inicializar a página.
  const declarations = source.slice(openingTagEnd + 1, builderEnd);
  const sandbox = Object.create(null);
  const result = vm.runInNewContext(
    declarations + "\n;({ buildCompleteQuestionBank, getBank: () => QUESTION_BANK, getPassages: () => PORTUGUESE_PASSAGES })",
    sandbox,
    { timeout: 15000 }
  );

  result.buildCompleteQuestionBank();
  return {
    questions: Array.from(result.getBank()),
    passages: result.getPassages()
  };
}

function validateBank(questions, passages) {
  const errors = [];
  const byDiscipline = {};
  const answerCounts = { C: 0, E: 0 };
  const ids = new Set();
  const statements = new Set();
  const passageIds = new Set(Object.keys(passages || {}));

  for (const q of questions) {
    byDiscipline[q.discipline] = (byDiscipline[q.discipline] || 0) + 1;

    if (!q.id) errors.push("Questão sem ID.");
    else if (ids.has(q.id)) errors.push(`ID repetido: ${q.id}`);
    else ids.add(q.id);

    if (!q.statement || !String(q.statement).trim()) errors.push(`Enunciado vazio: ${q.id}`);
    if (!["C", "E"].includes(q.answer)) errors.push(`Gabarito inválido em ${q.id}: ${q.answer}`);
    else answerCounts[q.answer]++;

    if (!q.discipline) errors.push(`Matéria ausente em ${q.id}`);
    if (!q.topic) errors.push(`Assunto ausente em ${q.id}`);

    const normalized = String(q.statement || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]/g, "");
    if (!normalized) errors.push(`Enunciado sem conteúdo útil: ${q.id}`);
    else if (statements.has(normalized)) errors.push(`Enunciado duplicado no banco final: ${q.id}`);
    else statements.add(normalized);

    if (q.passageId && !passageIds.has(q.passageId)) {
      errors.push(`Texto-base não encontrado (${q.passageId}) na questão ${q.id}`);
    }
  }

  const passageCount = Object.keys(passages || {}).length;
  return { errors, byDiscipline, answerCounts, passageCount };
}

try {
  const { questions, passages } = buildSiteBank(html);
  const report = validateBank(questions, passages);

  console.log("\n=== PRÉ-VALIDAÇÃO DO BANCO DO SITE ===");
  console.log(`Total de questões: ${questions.length}`);
  console.log(`Textos-base: ${report.passageCount}`);
  console.log("\nQuestões por matéria:");
  for (const [discipline, count] of Object.entries(report.byDiscipline)) {
    console.log(`- ${discipline}: ${count}`);
  }
  console.log("\nGabaritos:");
  console.log(`- Certo (C): ${report.answerCounts.C}`);
  console.log(`- Errado (E): ${report.answerCounts.E}`);

  if (report.errors.length) {
    console.error(`\nVALIDAÇÃO REPROVADA: ${report.errors.length} problema(s).`);
    for (const error of report.errors.slice(0, 30)) console.error(`- ${error}`);
    if (report.errors.length > 30) console.error("- ... demais problemas omitidos");
    process.exitCode = 1;
  } else {
    console.log("\nVALIDAÇÃO APROVADA: nenhum problema estrutural encontrado.");
    console.log("Nenhum dado foi enviado ao Supabase. Esta etapa é somente uma conferência.");
  }

  if (process.argv.includes("--export-json")) {
    const outputPath = path.join(path.dirname(htmlPath), "banco_validado_local.json");
    fs.writeFileSync(outputPath, JSON.stringify({ questions, passages }, null, 2), "utf8");
    console.log(`\nArquivo local criado: ${outputPath}`);
    console.log("ATENÇÃO: este JSON contém gabaritos. Não publique nem envie ao GitHub.");
  }
} catch (error) {
  console.error("\nNão foi possível montar o banco exatamente como o site:", error);
  process.exitCode = 1;
}
