/**
 * Importação inicial do banco de questões para o Supabase.
 *
 * Segurança:
 * - Execute somente em ambiente local confiável.
 * - Nunca coloque SUPABASE_SERVICE_ROLE_KEY no site ou em arquivos públicos.
 * - O script aborta se alguma das três tabelas já tiver registros.
 *
 * Requisitos: Node.js 18+ e @supabase/supabase-js
 * Variáveis de ambiente: SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY
 *
 * Execução:
 *   npm install @supabase/supabase-js
 *   SUPABASE_URL="..." SUPABASE_SERVICE_ROLE_KEY="..." node importar_questoes_supabase.js
 */

import fs from "node:fs";
import vm from "node:vm";
import { createClient } from "@supabase/supabase-js";

const SOURCE_FILE = new URL("./index.html", import.meta.url);
const BATCH_SIZE = 100;

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error("Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no ambiente local.");
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false }
});

function extractConst(source, name) {
  const marker = new RegExp("\\bconst\\s+" + name + "\\s*=\\s*");
  const match = marker.exec(source);
  if (!match) throw new Error(`Não encontrei a declaração ${name} no index.html.`);

  const start = match.index + match[0].length;
  let depth = 0;
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;

  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];

    if (lineComment) {
      if (ch === "\n") lineComment = false;
      continue;
    }
    if (blockComment) {
      if (ch === "*" && next === "/") { blockComment = false; i++; }
      continue;
    }
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (ch === "\\") { escaped = true; continue; }
      if (ch === quote) quote = null;
      continue;
    }

    if (ch === "/" && next === "/") { lineComment = true; i++; continue; }
    if (ch === "/" && next === "*") { blockComment = true; i++; continue; }
    if (ch === "\"" || ch === "'" || ch === "`") { quote = ch; continue; }

    if (ch === "[" || ch === "{" || ch === "(") depth++;
    if (ch === "]" || ch === "}" || ch === ")") depth--;

    if (ch === ";" && depth === 0) {
      const expression = source.slice(start, i);
      return vm.runInNewContext(`(${expression})`, Object.create(null), { timeout: 5000 });
    }
  }
  throw new Error(`Não consegui delimitar a declaração ${name}.`);
}

function normalizeStatement(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function cleanText(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function examYear(label) {
  const match = String(label ?? "").match(/\b(19|20)\d{2}\b/);
  return match ? Number(match[0]) : null;
}

function toDatabaseQuestion(q, passageId) {
  const sourceLabel = q.source === "EBOOK_ESTRATEGIA"
    ? "E-book — 300 Questões Comentadas"
    : q.source === "ORIGINAL"
      ? "Questão inédita do banco"
      : "Questão-base";

  return {
    statement: String(q.statement).trim(),
    bank: cleanText(q.source) ?? "QUESTOES_FIXAS",
    exam: cleanText(q.year),
    exam_year: examYear(q.year),
    subject: String(q.discipline ?? "GERAL"),
    topic: cleanText(q.topic),
    question_type: "true_false",
    alternatives: null,
    source_url: null,
    difficulty: "medium",
    context: cleanText(q.context),
    source_label: sourceLabel,
    exam_label: cleanText(q.year),
    concept: cleanText(q.concept),
    tip: cleanText(q.tip),
    legal_basis: cleanText(q.legalBasis),
    passage_id: passageId ?? null
  };
}

async function countRows(table) {
  const { count, error } = await supabase
    .from(table)
    .select("*", { count: "exact", head: true });
  if (error) throw new Error(`Falha ao verificar ${table}: ${error.message}`);
  return count ?? 0;
}

async function insertInBatches(table, rows) {
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE);
    const { error } = await supabase.from(table).insert(batch);
    if (error) {
      throw new Error(`Erro ao inserir em ${table}, lote ${Math.floor(i / BATCH_SIZE) + 1}: ${error.message}`);
    }
    console.log(`${table}: ${Math.min(i + batch.length, rows.length)}/${rows.length}`);
  }
}

async function main() {
  const counts = {
    questions: await countRows("questions"),
    question_answers: await countRows("question_answers"),
    question_passages: await countRows("question_passages")
  };

  if (Object.values(counts).some((n) => n !== 0)) {
    throw new Error(
      `Importação cancelada: as tabelas não estão vazias (${JSON.stringify(counts)}). ` +
      "Não apague dados automaticamente; revise antes de continuar."
    );
  }

  const html = fs.readFileSync(SOURCE_FILE, "utf8");
  const passagesSource = extractConst(html, "PORTUGUESE_PASSAGES");
  const seed = extractConst(html, "seedQuestions");
  const ebook = extractConst(html, "EBOOK_300_QUESTIONS");
  const parametric = extractConst(html, "PARAMETRIC_FACTS");

  const passages = Object.entries(passagesSource).map(([id, p]) => ({
    sourceId: id,
    title: p.title,
    content: (p.paragraphs ?? []).join("\n\n"),
    source_url: null
  }));

  const passageIdMap = new Map();
  for (const passage of passages) {
    const { data, error } = await supabase
      .from("question_passages")
      .insert({
        title: passage.title,
        content: passage.content,
        source_url: passage.source_url
      })
      .select("id")
      .single();
    if (error) throw new Error(`Erro ao inserir texto-base ${passage.sourceId}: ${error.message}`);
    passageIdMap.set(passage.sourceId, data.id);
  }

  const fixedQuestions = [...seed, ...ebook];
  const seen = new Set();
  const normalizedFixed = [];

  for (const q of fixedQuestions) {
    const key = normalizeStatement(q.statement);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    normalizedFixed.push(q);
  }

  const disciplineKeys = Object.keys(parametric);
  const examLabels = [
    "CEBRASPE • INSS 2022",
    "CEBRASPE • PF 2025",
    "CEBRASPE • TSE 2024",
    "CEBRASPE • CNJ 2024",
    "CEBRASPE • EMBRAPA 2025",
    "CEBRASPE • INSS 2026 (Adapt.)"
  ];

  const parametricQuestions = [];
  for (const discipline of disciplineKeys) {
    const prefix = discipline.slice(0, 4);
    let counter = fixedQuestions.filter((q) => q.discipline === discipline).length + 1;

    const groups = parametric[discipline] ?? [];
    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const group = groups[gIdx];
      for (let iIdx = 0; iIdx < (group.items ?? []).length; iIdx++) {
        const item = group.items[iIdx];
        const key = normalizeStatement(item.s);
        if (!key || seen.has(key)) continue;
        seen.add(key);

        const isOriginal = (gIdx + iIdx) % 2 === 1;
        const year = isOriginal
          ? "CEBRASPE • Inédita"
          : examLabels[counter % examLabels.length];
        const prefixAnswer = item.a === "C" ? "Correto." : "Errado.";
        const explanation = /^(Correto|Errado)\./.test(item.e)
          ? item.e
          : `${prefixAnswer} ${item.e}`;

        parametricQuestions.push({
          id: `${prefix}-${String(counter).padStart(4, "0")}`,
          discipline,
          topic: group.topic,
          source: isOriginal ? "ORIGINAL" : "PAST_EXAMS",
          year,
          passageId: group.passageId ?? null,
          context: `Com base nas normas e entendimentos consolidados sobre ${group.topic}, julgue o item a seguir.`,
          statement: item.s,
          answer: item.a,
          explanation,
          concept: item.c ?? null,
          tip: item.t ?? null,
          legalBasis: item.l ?? null
        });
        counter++;
      }
    }
  }

  const allQuestions = [...normalizedFixed, ...parametricQuestions];
  const dbQuestions = allQuestions.map((q) =>
    toDatabaseQuestion(q, passageIdMap.get(q.passageId))
  );

  console.log(`Textos-base: ${passages.length}`);
  console.log(`Questões fixas após deduplicação: ${allQuestions.length}`);
  console.log("Iniciando inserção das questões...");

  for (let i = 0; i < dbQuestions.length; i += BATCH_SIZE) {
    const batch = dbQuestions.slice(i, i + BATCH_SIZE);
    const sourceBatch = allQuestions.slice(i, i + BATCH_SIZE);
    const { data, error } = await supabase
      .from("questions")
      .insert(batch)
      .select("id");

    if (error) {
      throw new Error(`Erro ao inserir questões, lote ${Math.floor(i / BATCH_SIZE) + 1}: ${error.message}`);
    }

    const answers = data.map((row, index) => {
      const q = sourceBatch[index];
      return {
        question_id: row.id,
        correct_answer: String(q.answer),
        explanation: cleanText(q.explanation),
        concept: cleanText(q.concept),
        tip: cleanText(q.tip),
        legal_basis: cleanText(q.legalBasis)
      };
    });

    const { error: answerError } = await supabase
      .from("question_answers")
      .insert(answers);
    if (answerError) {
      throw new Error(`Questões inseridas, mas houve falha ao inserir gabaritos do lote ${Math.floor(i / BATCH_SIZE) + 1}: ${answerError.message}`);
    }

    console.log(`Questões e gabaritos: ${Math.min(i + batch.length, dbQuestions.length)}/${dbQuestions.length}`);
  }

  const finalCounts = {
    questions: await countRows("questions"),
    question_answers: await countRows("question_answers"),
    question_passages: await countRows("question_passages")
  };
  console.log("Importação concluída. Contagem final:", finalCounts);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
