/**
 * Módulo de Integração com o iEscolar Online de Marizópolis
 * Sistema: PrimeFaces 11 (JSF) - https://marizopolis.iescolaronline.com.br/
 *
 * Escopo:
 * - Leitura e agrupamento de aulas da planilha anual até a data de hoje (horário local de Marizópolis).
 * - Tratamento de aulas geminadas (mesma data -> quantidade 2 e unificação de conteúdos).
 * - Identificação do diário aberto (Escola Batista, turma, turno e disciplina).
 * - Interface de prévia anual categorizada (prontas, registradas, indisponíveis, quantidade incompatível e conferência).
 * - Preenchimento assistido de uma data por vez para revisão e gravação manual pelo professor.
 */

import type { ParsedLessonRow, ParsedWorkbookSheet } from './excel-parser';

export interface IescolarDiaryInfo {
  escola?: string;
  serie?: string;
  ciclo?: string;
  turma?: string;
  turno?: string;
  disciplina?: string;
  anoLetivo?: string;
  label: string;
}

export interface IescolarDiaryItem {
  id: string;
  code?: string;
  serie: string;
  ciclo?: string;
  turma: string;
  turno: string;
  disciplina: string;
  escola?: string;
  label: string;
  actionUrl?: string;
}

export type IescolarScreenType = 'gerenciar_diarios' | 'registro_aula' | 'frequencia' | 'login' | 'outro';

export interface IescolarSyncResult {
  status: 'success' | 'wrong_screen' | 'loading' | 'empty' | 'unauthenticated' | 'error';
  screen: IescolarScreenType;
  diaries?: IescolarDiaryItem[];
  message: string;
  targetMenuUrl?: string;
  currentDiary?: IescolarDiaryInfo;
}

export interface IescolarSheetMatchResult {
  sheet: ParsedWorkbookSheet | null;
  isAmbiguous: boolean;
  requiresSelection: boolean;
  score: number;
  reason?: string;
}

export type IescolarPreviewStatus =
  | 'pronta'
  | 'registrada'
  | 'indisponivel'
  | 'quantidade_incompativel'
  | 'conferencia';

export interface IescolarPreviewGroup {
  date: string; // DD/MM/AAAA
  isoDate: string; // YYYY-MM-DD
  lessons: ParsedLessonRow[];
  quantity: number;
  combinedTopic: string;
  combinedMethodology?: string;
  combinedObservations?: string;
  combinedBncc?: string;
  combinedRecursos?: string;
  combinedAtividade?: string;
  status: IescolarPreviewStatus;
  statusReason: string;
  unmappedFields: string[];
}

/**
 * Retorna a data atual no fuso horário local de Marizópolis (America/Fortaleza - UTC-3)
 * zerada em 00:00:00 para comparações de corte.
 */
export function getMarizopolisCurrentDate(): Date {
  try {
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Fortaleza',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.format(now).split('-');
    const year = parseInt(parts[0] ?? '0', 10);
    const month = parseInt(parts[1] ?? '1', 10) - 1;
    const day = parseInt(parts[2] ?? '1', 10);
    return new Date(year, month, day);
  } catch {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
}

/**
 * Converte data DD/MM/AAAA ou YYYY-MM-DD para objeto Date em meia-noite local
 */
export function parseDateToMidnight(dateStr: string): Date | null {
  if (!dateStr) return null;
  const str = dateStr.trim();

  // DD/MM/AAAA
  const brMatch = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (brMatch && brMatch[1] && brMatch[2] && brMatch[3]) {
    const d = parseInt(brMatch[1], 10);
    const m = parseInt(brMatch[2], 10) - 1;
    const y = parseInt(brMatch[3], 10);
    return new Date(y, m, d);
  }

  // YYYY-MM-DD
  const isoMatch = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (isoMatch && isoMatch[1] && isoMatch[2] && isoMatch[3]) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10) - 1;
    const d = parseInt(isoMatch[3], 10);
    return new Date(y, m, d);
  }

  return null;
}

/**
 * Normaliza textos para comparação flexível (minúsculas, sem acentos e sem pontuação)
 */
export function normalizeText(str: string): string {
  if (!str) return '';
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extrai numerais romanos (ex: "IV", "III", "II", "I") ou numerais arábicos de ciclos
 * a partir de nomes de abas, séries ou títulos (ex: "CICLO IV", "Linguagem Matemática - IV", "Ciclo 4")
 */
export function extractRomanNumeral(str: string): string | null {
  if (!str) return null;
  // Casos como: "CICLO IV", "Linguagem Matemática - IV", " - IV", " - III", "IV", "III"
  // Ordenado por comprimento decrescente para evitar casamentos parciais
  const mRoman = str.match(/\b(VIII|VII|VI|III|II|IV|IX|V|X|I)\b/i);
  if (mRoman && mRoman[1]) {
    return mRoman[1].toUpperCase();
  }
  // Casos como: "Ciclo 4", "Ciclo 3", "Série 4"
  const mArabic = str.match(/\b(?:ciclo|ano|série|serie|etapa)\s*([1-9]|10)\b/i);
  if (mArabic && mArabic[1]) {
    const num = parseInt(mArabic[1], 10);
    const romans = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
    return romans[num] || null;
  }
  return null;
}

/**
 * Detecta o diário aberto na tela do iEscolar
 * (Lê Série/Ciclo, Turma, Turno e Disciplinas completas, ex: Série:CICLO IV, Turma:UNICA, Turno:NOITE, Disciplinas:LINGUAGEM MATEMÁTICA)
 */
export function detectIescolarDiaryInfo(sourceText?: string): IescolarDiaryInfo {
  let escola = '';
  let serie = '';
  let turma = '';
  let turno = '';
  let disciplina = '';

  let fullText = sourceText || '';
  let headers = '';

  if (typeof document !== 'undefined' && document.body) {
    // Leitura direta dos pares oficiais do cabeçalho do iEscolar (label.output-sup + label.output-inf)
    if (!sourceText) {
      const supLabels = Array.from(document.querySelectorAll<HTMLElement>('label.output-sup'));
      for (const sup of supLabels) {
        const key = normalizeText(sup.textContent || '');
        const inf = sup.nextElementSibling?.classList.contains('output-inf')
          ? sup.nextElementSibling
          : sup.parentElement?.querySelector<HTMLElement>('label.output-inf');
        const val = (inf?.textContent || '').trim();
        if (!val) continue;
        if (!serie && (key.includes('serie') || key.includes('ciclo') || key.includes('etapa'))) serie = val;
        else if (!turma && key.includes('turma')) turma = val;
        else if (!turno && key.includes('turno')) turno = val;
        else if (!disciplina && (key.includes('disciplina') || key.includes('componente'))) disciplina = val;
      }
    }

    const scopeClone = document.body.cloneNode(true) as HTMLElement;
    scopeClone.querySelectorAll('script, style, noscript').forEach(el => el.remove());

    if (!fullText) {
      fullText = scopeClone.innerText || scopeClone.textContent || '';
    }
    headers = Array.from(
      scopeClone.querySelectorAll('h1, h2, h3, h4, h5, .ui-panel-title, .ui-card-title, .breadcrumb, .ui-breadcrumb, .page-title, th')
    ).map(e => (e.textContent || '').trim()).join(' • ');
  }

  // 1. Escola (ex: Escola Batista, Escola Municipal Batista)
  const escolaMatch = fullText.match(/(?:Escola\s*(?:Municipal)?\s*Batista|Escola\s*[^•\n\r,]+)/i);
  if (escolaMatch) {
    escola = escolaMatch[0].trim();
  }

  // Função auxiliar de extração tolerante por chave e valor
  const extractField = (keys: string[], targetText: string): string => {
    for (const key of keys) {
      const reg = new RegExp(
        `(?:${key})\\s*[:\\-]?\\s*([^•\\n\\r\\t,]+?)(?=\\s*(?:Séries?|Series?|Ciclos?|Etapas?|Turmas?|Turnos?|Disciplinas?|Componentes?|Professores?|Salas?|Cargas?|Horários?|$|\\n|•|,))`,
        'i'
      );
      const m = targetText.match(reg);
      if (m && m[1]) {
        const cleaned = m[1].replace(/^[^\w\s]+|[^\w\s]+$/g, '').trim();
        if (cleaned.length >= 1 && cleaned.length < 90) return cleaned;
      }
    }
    return '';
  };

  // 2. Série / Ciclo / Etapa (ex: "CICLO IV", "CICLO III", "6º ANO")
  if (!serie) {
    serie = extractField(['Séries?', 'Series?', 'Ciclos?', 'Etapas?'], fullText)
      || extractField(['Séries?', 'Series?', 'Ciclos?', 'Etapas?'], headers);
  }

  if (!serie) {
    const cicloDirect = fullText.match(/\b(CICLO\s*(?:I{1,3}|IV|V|VI|VII|VIII|IX|X|\d+))\b/i);
    if (cicloDirect && cicloDirect[1]) {
      serie = cicloDirect[1].toUpperCase();
    }
  }

  // 3. Turma (ex: "UNICA", "6º Ano A", "Turma Única")
  if (!turma) {
    turma = extractField(['Turmas?', 'Ano\\/Turma'], fullText)
      || extractField(['Turmas?', 'Ano\\/Turma'], headers);
  }

  if (!turma) {
    const turmaHeaderMatch = headers.match(/(\d[ºª°]?\s*(?:Ano|Série|Serie)\s*[A-Z]|\b\d[ºª°]?\s*[A-Z]\b)/i);
    if (turmaHeaderMatch) {
      turma = turmaHeaderMatch[1] || turmaHeaderMatch[0];
    }
  }

  // 4. Turno (ex: "NOITE", "MANHÃ", "TARDE", "MATUTINO", "VESPERTINO")
  if (!turno) {
    turno = extractField(['Turnos?'], fullText) || extractField(['Turnos?'], headers);
  }
  if (!turno) {
    const turnoDirect = fullText.match(/\b(Manhã|Matutino|Tarde|Vespertino|Noite|Noturno|Integral)\b/i);
    if (turnoDirect) turno = turnoDirect[0].toUpperCase();
  }

  // 5. Disciplina / Disciplinas / Componente Curricular (ex: "LINGUAGEM MATEMÁTICA", "PENSAMENTO COMPUTACIONAL")
  if (!disciplina) {
    disciplina = extractField(['Disciplinas?', 'Componentes?\\s*Curriculares?'], fullText)
      || extractField(['Disciplinas?', 'Componentes?\\s*Curriculares?'], headers);
  }

  // Fallback por varredura de elementos estruturados (<label>, <th>, etc.)
  if (!serie || !turma || !turno || !disciplina) {
    const labelNodes = Array.from(document.querySelectorAll('label, th, dt, strong, b, .ui-outputlabel'));
    for (const node of labelNodes) {
      const txt = (node.textContent || '').trim().toLowerCase();
      const getVal = () => {
        const sibling = node.nextElementSibling || node.parentElement?.querySelector('span, td, dd, div');
        return sibling ? (sibling.textContent || '').trim() : '';
      };
      if (!serie && (txt.includes('série') || txt.includes('serie') || txt.includes('ciclo'))) {
        const val = getVal();
        if (val && !val.toLowerCase().includes('série') && val.length < 80) serie = val;
      }
      if (!turma && txt.includes('turma')) {
        const val = getVal();
        if (val && !val.toLowerCase().includes('turma') && val.length < 80) turma = val;
      }
      if (!turno && txt.includes('turno')) {
        const val = getVal();
        if (val && !val.toLowerCase().includes('turno') && val.length < 80) turno = val;
      }
      if (!disciplina && (txt.includes('disciplina') || txt.includes('componente'))) {
        const val = getVal();
        if (val && !val.toLowerCase().includes('disciplina') && val.length < 80) disciplina = val;
      }
    }
  }

  // Fallback por disciplinas comuns conhecidas caso a página não tenha prefixo claro
  if (!disciplina) {
    const commonDisciplines = [
      'Linguagem Matemática',
      'Pensamento Computacional',
      'Informática',
      'Informatica',
      'Matemática',
      'Matematica',
      'Língua Portuguesa',
      'Portugues',
      'Ciências',
      'Historia',
      'Geografia',
      'Artes',
      'Educação Física',
      'Inglês',
      'Ensino Religioso',
      'Robótica',
    ];
    for (const d of commonDisciplines) {
      if (normalizeText(headers).includes(normalizeText(d)) || normalizeText(fullText).includes(normalizeText(d))) {
        disciplina = d;
        break;
      }
    }
  }

  // Extrai o ciclo/numeral romano se houver (ex: "IV" de "CICLO IV")
  const ciclo = extractRomanNumeral(serie) || extractRomanNumeral(turma) || undefined;

  // Montagem da label completa para o professor conferir na prévia
  const turmaDisplay = turma
    ? (turma.toUpperCase() === 'UNICA' ? 'Turma Única' : `Turma ${turma}`)
    : '';

  const parts = [
    disciplina,
    serie,
    turmaDisplay,
    turno,
  ].filter(Boolean);

  const label = parts.length > 0
    ? parts.join(' • ')
    : (escola ? `${escola} • Diário Aberto` : 'Diário iEscolar Aberto');

  return { escola, serie, ciclo, turma, turno, disciplina, label };
}

/**
 * Associa a aba correta da planilha com o diário aberto no iEscolar
 * Diferencia rigorosamente ciclos e numerais romanos (ex: Ciclo III vs IV).
 */
export function findMatchingSheetForIescolar(
  savedSheets: ParsedWorkbookSheet[],
  diaryInfo: IescolarDiaryInfo
): IescolarSheetMatchResult {
  if (!savedSheets || savedSheets.length === 0) {
    return { sheet: null, isAmbiguous: false, requiresSelection: false, score: 0 };
  }

  // Filtra abas auxiliares
  const lessonSheets = savedSheets.filter(s => {
    const n = s.sheetName.toLowerCase();
    return !n.includes('visão') && !n.includes('visao') && !n.includes('horario') && !n.includes('resumo') && s.lessons.length > 0;
  });

  const candidates = lessonSheets.length > 0 ? lessonSheets : savedSheets;
  if (candidates.length === 1) {
    return { sheet: candidates[0] ?? null, isAmbiguous: false, requiresSelection: false, score: 100 };
  }

  const diaryRoman = diaryInfo.ciclo
    || extractRomanNumeral(diaryInfo.serie || '')
    || extractRomanNumeral(diaryInfo.label);

  const normDisc = normalizeText(diaryInfo.disciplina || '');
  const normSerie = normalizeText(diaryInfo.serie || '');
  const normTurma = normalizeText(diaryInfo.turma || '');
  const normTurno = normalizeText(diaryInfo.turno || '');

  const scored = candidates.map(s => {
    let score = 0;
    const sheetCombined = `${s.sheetName} ${s.sheetTitle || ''}`;
    const normSheet = normalizeText(sheetCombined);
    const sheetRoman = extractRomanNumeral(s.sheetName) || extractRomanNumeral(s.sheetTitle || '');

    // 1. MATCH DE NUMERAL ROMANO / CICLO (Peso Decisivo!)
    if (diaryRoman) {
      if (sheetRoman) {
        if (sheetRoman === diaryRoman) {
          score += 400; // Bônus decisivo pelo ciclo/série bater exatamente (ex: IV <-> IV, III <-> III)
        } else {
          score -= 500; // Penalidade decisiva por ciclo divergente (ex: IV vs III)!
        }
      } else {
        // Diário tem ciclo explícito mas a aba não tem nenhum ciclo
        score -= 50;
      }
    }

    // 2. MATCH DA DISCIPLINA COMPLETA (ex: "LINGUAGEM MATEMÁTICA")
    if (normDisc) {
      if (normSheet.includes(normDisc)) {
        score += 250;
      } else {
        const discWords = normDisc.split(' ').filter(w => w.length > 2);
        let matchedCount = 0;
        for (const w of discWords) {
          if (normSheet.includes(w)) {
            score += 40;
            matchedCount++;
          }
        }
        if (discWords.length > 0 && matchedCount === discWords.length) {
          score += 60; // Bônus por casar todas as palavras
        }
      }
    }

    // Casamento especial de disciplina semestral: Informática vs Pensamento Computacional
    if (
      (normDisc.includes('pensamento') && normSheet.includes('computacional')) ||
      (normDisc.includes('computacional') && normSheet.includes('pensamento')) ||
      (normDisc.includes('informatica') && normSheet.includes('informatica'))
    ) {
      score += 150;
    }

    // 3. MATCH DA SÉRIE / CICLO TEXTUAL
    if (normSerie && normSheet.includes(normSerie)) {
      score += 80;
    }

    // 4. MATCH DE TURMA
    if (normTurma && normTurma !== 'unica') {
      if (normSheet.includes(normTurma)) score += 40;
    } else if (normTurma === 'unica' && (normSheet.includes('unica') || normSheet.includes('turma unica'))) {
      score += 20;
    }

    // 5. MATCH DE TURNO
    if (normTurno && normSheet.includes(normTurno)) {
      score += 30;
    }

    return { sheet: s, sheetRoman, score };
  }).sort((a, b) => b.score - a.score);

  const best = scored[0];
  const second = scored[1];

  // Identifica se há distinção de ciclos entre as abas candidatas (ex: aba III e aba IV)
  const candidateRomans = new Set(candidates.map(s => extractRomanNumeral(s.sheetName)).filter(Boolean));
  const hasMultipleCyclesInSheets = candidateRomans.size > 1;

  // Se o diário NÃO tem ciclo/série identificado e as abas têm ciclos distintos:
  const missingDiaryCycleWhenNeeded = !diaryRoman && hasMultipleCyclesInSheets;

  if (!best) {
    return { sheet: candidates[0] ?? null, isAmbiguous: true, requiresSelection: true, score: 0, reason: 'Nenhuma aba disponível.' };
  }

  // Se há empate de pontuação ou diferença muito estreita entre as melhores
  const isScoreTie = Boolean(second && (best.score - second.score < 50));

  // Se a pontuação do melhor for inválida
  const isInvalidScore = best.score <= 0;

  const requiresSelection = missingDiaryCycleWhenNeeded || isScoreTie || isInvalidScore;
  const isAmbiguous = requiresSelection;

  let reason = '';
  if (missingDiaryCycleWhenNeeded) {
    reason = 'Série/Ciclo não identificada no diário e a planilha possui múltiplas abas com ciclos (ex: III e IV).';
  } else if (isScoreTie) {
    reason = 'Empate de pontuação entre as abas da planilha.';
  } else if (isInvalidScore) {
    reason = 'Nenhuma aba atingiu pontuação mínima de compatibilidade.';
  }

  return {
    sheet: best.score > 0 ? best.sheet : (candidates[0] ?? null),
    isAmbiguous,
    requiresSelection,
    score: best.score,
    reason,
  };
}

/**
 * Extrai estritamente as datas da coluna "Data Aula" de uma tabela de registros do iEscolar,
 * ignorando a coluna "Data Registro" (que contém data + hora de lançamento, ex: "08/12/2026 16:00").
 */
export function extractRegisteredDatesFromTableRows(
  headers: string[],
  rows: string[][]
): Set<string> {
  const dates = new Set<string>();
  const normHeaders = headers.map(h => normalizeText(h));

  // Identifica explicitamente a coluna "Data Aula" (e exclui "Data Registro")
  const dataAulaIdx = normHeaders.findIndex(
    h => h.includes('data aula') || (h.includes('data') && !h.includes('registro') && !h.includes('acao'))
  );

  for (const cells of rows) {
    if (!cells || cells.length === 0) continue;
    const joinedLower = cells.join(' ').toLowerCase();
    if (joinedLower.includes('nenhum registro') || joinedLower.includes('nenhuma aula')) continue;

    if (dataAulaIdx !== -1 && cells[dataAulaIdx]) {
      const m = cells[dataAulaIdx].trim().match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/);
      if (m && m[1] && m[2] && m[3]) {
        dates.add(`${m[1].padStart(2, '0')}/${m[2].padStart(2, '0')}/${m[3]}`);
      }
      continue;
    }

    // Fallback sem cabeçalho: prefere célula com data pura DD/MM/AAAA (sem horário HH:mm de Data Registro)
    let matchedPure = false;
    for (const cellText of cells) {
      const pure = cellText.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
      if (pure && pure[1] && pure[2] && pure[3]) {
        dates.add(`${pure[1].padStart(2, '0')}/${pure[2].padStart(2, '0')}/${pure[3]}`);
        matchedPure = true;
      }
    }

    if (!matchedPure && cells.length >= 2) {
      // Na tabela oficial do iEscolar, coluna 0 = Data Registro e coluna 1 = Data Aula
      const cellSecond = cells[1] ?? '';
      const m = cellSecond.trim().match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/);
      if (m && m[1] && m[2] && m[3]) {
        dates.add(`${m[1].padStart(2, '0')}/${m[2].padStart(2, '0')}/${m[3]}`);
      }
    }
  }

  return dates;
}

function collectRegisteredDatesFromDOMTables(): Set<string> {
  const result = new Set<string>();
  if (typeof document === 'undefined') return result;

  const tables = new Set<HTMLTableElement>();
  document
    .querySelectorAll<HTMLTableElement>(
      '#dataTableRegistroAula table, [id*="dataTableRegistroAula"] table, table[id*="dataTableRegistroAula"], .ui-datatable table, .p-datatable table'
    )
    .forEach(t => {
      if (!t.classList.contains('ui-datepicker-calendar')) tables.add(t);
    });

  // Garante captura mesmo se o tbody estiver diretamente sob um table sem classe .ui-datatable
  document
    .querySelectorAll<HTMLTableSectionElement>('tbody[id*="dataTableRegistroAula"]')
    .forEach(tb => {
      const parentTable = tb.closest('table');
      if (parentTable) tables.add(parentTable);
    });

  tables.forEach(table => {
    const headerCells = Array.from(table.querySelectorAll('thead th')).map(th => {
      const idHint = (th.id || '').toLowerCase();
      if (idHint.includes('colunadataacao')) return 'Data Registro';
      if (idHint.includes('colunadata')) return 'Data Aula';
      return (th.textContent || '').trim();
    });

    const bodyRows = Array.from(table.querySelectorAll('tbody tr'))
      .filter(tr => !tr.classList.contains('ui-datatable-empty-message'))
      .map(tr => Array.from(tr.querySelectorAll('td')).map(td => (td.textContent || '').trim()));

    const found = extractRegisteredDatesFromTableRows(headerCells, bodyRows);
    found.forEach(d => result.add(d));
  });

  return result;
}

/**
 * Inspeciona o calendário PrimeFaces e tabelas de registros da página
 * para identificar quais datas já possuem aulas gravadas.
 */
export function detectIescolarRegisteredDates(): { dates: Set<string>; uncertainDates: Set<string> } {
  const dates = new Set<string>();
  const uncertainDates = new Set<string>();

  if (typeof document === 'undefined') {
    return { dates, uncertainDates };
  }

  // 1. Calendário PrimeFaces (.ui-datepicker-calendar ou p:calendar inline)
  const calendarCells = document.querySelectorAll<HTMLElement>(
    '#formRegistroAula .ui-datepicker-calendar td, #formRegistroAula .p-datepicker-calendar td, .ui-datepicker-calendar td, .p-datepicker-calendar td, table[class*="calendar"] td'
  );

  calendarCells.forEach(cell => {
    if (cell.classList.contains('ui-datepicker-other-month') || cell.classList.contains('p-datepicker-other-month')) {
      return;
    }

    const dayLink = cell.querySelector('a, span');
    const dayText = (dayLink?.textContent || cell.textContent || '').trim();
    const dayNum = parseInt(dayText, 10);
    if (isNaN(dayNum) || dayNum < 1 || dayNum > 31) return;

    // Recupera mês e ano do cabeçalho do calendário (inclui "Março2026")
    const calContainer = cell.closest<HTMLElement>('.ui-datepicker, .p-datepicker, .ui-calendar');
    let monthIdx = -1;
    let yearNum = -1;

    if (calContainer) {
      const headerParsed = readCalendarHeaderMonthYear(calContainer);
      if (headerParsed) {
        monthIdx = headerParsed.month;
        yearNum = headerParsed.year;
      }
    }

    // Se não encontrou no header, tenta atributos da célula
    const dataYear = cell.getAttribute('data-year');
    const dataMonth = cell.getAttribute('data-month');
    if (dataYear && dataMonth) {
      yearNum = parseInt(dataYear, 10);
      monthIdx = parseInt(dataMonth, 10);
    }

    if (monthIdx === -1 || isNaN(yearNum)) {
      const today = getMarizopolisCurrentDate();
      yearNum = today.getFullYear();
      monthIdx = today.getMonth();
    }

    const dd = String(dayNum).padStart(2, '0');
    const mm = String(monthIdx + 1).padStart(2, '0');
    const dateFormatted = `${dd}/${mm}/${yearNum}`;

    // Ignora destaque nativo de "hoje" ou "dia selecionado" para evitar falso positivo de aula registrada
    const isTodayOrSelectedOnly =
      cell.classList.contains('ui-datepicker-today') ||
      cell.classList.contains('ui-datepicker-current-day') ||
      Boolean(dayLink?.classList.contains('ui-state-active'));

    const clsCombined = `${cell.className || ''} ${dayLink?.className || ''}`.toLowerCase();
    const hasExplicitRegisteredClass =
      clsCombined.includes('registrad') ||
      clsCombined.includes('has-event') ||
      clsCombined.includes('dia-com-aula') ||
      clsCombined.includes('aula-registrada') ||
      Boolean(cell.querySelector('.pi-check, .ui-icon-check, .fa-check'));

    const hasHighlightClass =
      !isTodayOrSelectedOnly &&
      (cell.classList.contains('ui-state-highlight') ||
        Boolean(dayLink?.classList.contains('ui-state-highlight')) ||
        cell.classList.contains('p-highlight'));

    const styleBg = (cell.getAttribute('style') || '') + (dayLink?.getAttribute('style') || '');
    const hasColorIndicator = styleBg.includes('background') && !styleBg.includes('transparent');

    if (hasExplicitRegisteredClass || hasHighlightClass || hasColorIndicator) {
      dates.add(dateFormatted);
    } else {
      const titleAttr = (cell.getAttribute('title') || dayLink?.getAttribute('title') || '').toLowerCase();
      if (titleAttr.includes('aula') || titleAttr.includes('registro') || titleAttr.includes('conteudo')) {
        uncertainDates.add(dateFormatted);
      }
    }
  });

  // 2. Tabela oficial de aulas registradas (#dataTableRegistroAula — somente coluna "Data Aula")
  const tableDates = collectRegisteredDatesFromDOMTables();
  tableDates.forEach(d => dates.add(d));

  return { dates, uncertainDates };
}

/**
 * Monta a lista estruturada de prévia até a data atual, agrupando por dia
 * e classificando status rigorosamente.
 */
export function buildIescolarPreview(
  sheetLessons: ParsedLessonRow[],
  diaryInfo: IescolarDiaryInfo,
  registeredData: { dates: Set<string>; uncertainDates: Set<string> }
): IescolarPreviewGroup[] {
  const marizopolisToday = getMarizopolisCurrentDate();

  // 1. Agrupar linhas da planilha pela mesma data mantendo a ordem
  const groupsMap = new Map<string, ParsedLessonRow[]>();

  for (const lesson of sheetLessons) {
    if (!lesson.date || !lesson.topic) continue;
    const existing = groupsMap.get(lesson.date) || [];
    existing.push(lesson);
    groupsMap.set(lesson.date, existing);
  }

  const result: IescolarPreviewGroup[] = [];

  for (const [dateStr, lessons] of groupsMap.entries()) {
    const dateObj = parseDateToMidnight(dateStr);
    if (!dateObj) continue;

    // Regra: mantém as aulas futuras na planilha para próxima execução (não entram na prévia de preenchimento)
    if (dateObj > marizopolisToday) {
      continue;
    }

    const yyyy = dateObj.getFullYear();
    const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
    const dd = String(dateObj.getDate()).padStart(2, '0');
    const isoDate = `${yyyy}-${mm}-${dd}`;

    const quantity = lessons.length;

    // Unificação de Conteúdos
    const combinedTopic = lessons.length > 1
      ? lessons.map((l, idx) => `Aula ${l.number || idx + 1}: ${l.topic}`).join('\n')
      : (lessons[0]?.topic ?? '');

    // Unificação de Metodologias
    const metList = Array.from(new Set(lessons.map(l => l.methodology).filter(Boolean)));
    const combinedMethodology = metList.length > 0 ? metList.join('; ') : undefined;

    // Observações
    const obsList = Array.from(new Set(lessons.map(l => l.observations).filter(Boolean)));
    const combinedObservations = obsList.length > 0 ? obsList.join('; ') : undefined;

    // BNCC opcional
    const bnccList = Array.from(new Set(lessons.map(l => l.bncc).filter(Boolean)));
    const combinedBncc = bnccList.length > 0 ? bnccList.join('; ') : undefined;

    // Recursos Didáticos opcionais
    const recList = Array.from(new Set(lessons.map(l => l.recursosDidaticos).filter(Boolean)));
    const combinedRecursos = recList.length > 0 ? recList.join('; ') : undefined;

    // Atividade opcional
    const ativList = Array.from(new Set(lessons.map(l => l.atividade).filter(Boolean)));
    const combinedAtividade = ativList.length > 0 ? ativList.join('\n') : undefined;

    const unmappedFields: string[] = [];

    // Classificação de Status
    let status: IescolarPreviewStatus = 'pronta';
    let statusReason = 'Pronta para preenchimento';

    if (registeredData.dates.has(dateStr)) {
      status = 'registrada';
      statusReason = 'Data já sinalizada como registrada no diário (mantida fora do preenchimento)';
    } else if (registeredData.uncertainDates.has(dateStr)) {
      status = 'conferencia';
      statusReason = 'Possui indício de registro anterior no calendário. Confira antes de preencher';
    } else if (quantity > 4) {
      status = 'quantidade_incompativel';
      statusReason = `Quantidade elevada (${quantity} aulas no mesmo dia). Verifique a planilha`;
    } else {
      // Pronta
      status = 'pronta';
      statusReason = quantity >= 2
        ? `Pronta (Aulas Geminadas: ${quantity} aulas agrupadas para preenchimento)`
        : 'Pronta para preenchimento';
    }

    result.push({
      date: dateStr,
      isoDate,
      lessons,
      quantity,
      combinedTopic,
      combinedMethodology,
      combinedObservations,
      combinedBncc,
      combinedRecursos,
      combinedAtividade,
      status,
      statusReason,
      unmappedFields,
    });
  }

  // Ordenação cronológica rigorosa
  return result.sort((a, b) => {
    const da = parseDateToMidnight(a.date)?.getTime() || 0;
    const db = parseDateToMidnight(b.date)?.getTime() || 0;
    return da - db;
  });
}

/**
 * Injeta um script no contexto principal da página (MAIN world) para acessar window.CKEDITOR
 */
export function injectScriptToPage(code: string): void {
  if (typeof document === 'undefined') return;
  try {
    const script = document.createElement('script');
    script.textContent = code;
    (document.head || document.documentElement).appendChild(script);
    script.remove();
  } catch (err) {
    console.warn('[Professor Sync] Erro ao injetar script no contexto da página:', err);
  }
}

/**
 * Formata o texto de tópicos para HTML do CKEditor preservando quebras de linha
 */
export function formatTopicForEditorHtml(topic: string): string {
  if (!topic) return '<p></p>';
  const lines = topic.split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length <= 1) {
    return `<p>${topic.replace(/\n/g, '<br/>')}</p>`;
  }
  return lines.map(line => `<p>${line}</p>`).join('');
}

export interface ConteudoEditorElements {
  label: HTMLElement | null;
  container: HTMLElement | null;
  textarea: HTMLTextAreaElement | null;
  iframe: HTMLIFrameElement | null;
  textareaId: string | null;
}

export interface EditorBlockExclude {
  textareaIds?: Set<string>;
  textareas?: Set<HTMLTextAreaElement>;
  iframes?: Set<HTMLIFrameElement>;
}

const KNOWN_DISTINCT_EDITOR_LABELS = [
  'conteudo',
  'conteudos',
  'objeto de conhecimento',
  'objetos de conhecimento',
  'outras metodologias',
  'outra metodologia',
  'metodologia',
  'metodologias',
  'recursos didaticos',
  'recursos',
  'atividade',
  'atividades',
  'habilidades bncc',
  'habilidades',
  'bncc',
  'observacao',
  'observacoes',
  'avaliacao',
];

/**
 * Localiza no formulário (#formRegistroAula) o bloco de um editor identificado pelo texto do seu label.
 * Sobe até o div pai que contém o textarea oculto do JSF e o iframe.cke_wysiwyg_frame do CKEditor,
 * sem nunca invadir um container compartilhado com outro campo/editor.
 */
export function findEditorBlockByLabel(
  labelNames: string[],
  rootElement?: HTMLElement | null,
  exclude?: EditorBlockExclude
): ConteudoEditorElements {
  const empty: ConteudoEditorElements = {
    label: null,
    container: null,
    textarea: null,
    iframe: null,
    textareaId: null,
  };

  const primaryRoot = rootElement || (typeof document !== 'undefined'
    ? (document.querySelector<HTMLElement>('#formRegistroAula') || document.querySelector<HTMLElement>('form[id*="RegistroAula"]') || document.body)
    : null);

  if (!primaryRoot) return empty;

  const targetNormSet = new Set(labelNames.map(n => normalizeText(n)));
  const otherFieldNorms = KNOWN_DISTINCT_EDITOR_LABELS.filter(lbl => {
    for (const t of targetNormSet) {
      if (lbl === t || lbl.includes(t) || t.includes(lbl)) return false;
    }
    return true;
  });

  const searchInRoot = (root: HTMLElement): ConteudoEditorElements => {
    const allElements = Array.from(
      root.querySelectorAll<HTMLElement>('label, div.ui-outputlabel, span.ui-outputlabel, div, span, th, strong, b, legend')
    );
    let targetLabel: HTMLElement | null = null;

    // 1. Correspondência exata
    for (const name of labelNames) {
      const targetUpper = name.trim().toUpperCase();
      const targetNorm = normalizeText(name);

      for (const el of allElements) {
        const rawText = (el.textContent || '').trim().toUpperCase();
        const normText = normalizeText(el.textContent || '');

        if (rawText === targetUpper || rawText === `${targetUpper}:` || normText === targetNorm) {
          if (el.tagName.toLowerCase() === 'label' || el.children.length <= 1) {
            targetLabel = el;
            break;
          }
        }
      }
      if (targetLabel) break;
    }

    // 2. Fallback com startsWith (ex: "CONTEÚDO PROGRAMÁTICO", "CONTEÚDO (OBRIGATÓRIO)")
    if (!targetLabel) {
      for (const name of labelNames) {
        const targetNorm = normalizeText(name);
        for (const el of allElements) {
          const normText = normalizeText(el.textContent || '');
          if (normText.startsWith(targetNorm) && normText.length <= targetNorm.length + 25) {
            if (el.tagName.toLowerCase() === 'label' || el.children.length <= 1) {
              targetLabel = el;
              break;
            }
          }
        }
        if (targetLabel) break;
      }
    }

    if (!targetLabel) return empty;

    const isExcluded = (ta: HTMLTextAreaElement | null, fr: HTMLIFrameElement | null): boolean => {
      if (!exclude) return false;
      const taId = ta ? (ta.id || ta.name || null) : null;
      if (taId && exclude.textareaIds?.has(taId)) return true;
      if (ta && exclude.textareas?.has(ta)) return true;
      if (fr && exclude.iframes?.has(fr)) return true;
      return false;
    };

    const containsAnotherFieldLabel = (el: HTMLElement): boolean => {
      const labels = Array.from(el.querySelectorAll<HTMLElement>('label, div.ui-outputlabel, span.ui-outputlabel, legend, strong, b'));
      for (const lbl of labels) {
        if (lbl === targetLabel) continue;
        const norm = normalizeText(lbl.textContent || '');
        if (!norm || norm.length > 40) continue;
        if (otherFieldNorms.some(other => norm === other || norm.startsWith(`${other} `))) {
          return true;
        }
      }
      return false;
    };

    // Sobe até o container imediato deste campo, parando se cruzar para um ancestral compartilhado
    let container: HTMLElement | null = null;
    let textarea: HTMLTextAreaElement | null = null;
    let iframe: HTMLIFrameElement | null = null;

    let curr: HTMLElement | null = targetLabel.parentElement;
    let depth = 0;
    while (curr && depth < 4 && curr !== root) {
      const textareas = Array.from(curr.querySelectorAll<HTMLTextAreaElement>('textarea'));
      const iframes = Array.from(curr.querySelectorAll<HTMLIFrameElement>('iframe.cke_wysiwyg_frame, iframe'));

      // Se o ancestral já engloba múltiplos editores ou o label de outro campo distinto,
      // significa que este label NÃO possui um CKEditor próprio!
      if (textareas.length > 1 || iframes.length > 1 || containsAnotherFieldLabel(curr)) {
        break;
      }

      if (textareas.length === 1 || iframes.length === 1) {
        const candidateTa = textareas[0] || null;
        const candidateFr = iframes[0] || null;
        if (isExcluded(candidateTa, candidateFr)) {
          break;
        }
        textarea = candidateTa;
        iframe = candidateFr;
        container = curr;
        if (textarea && iframe) break;
      }

      curr = curr.parentElement;
      depth++;
    }

    if (!textarea && !iframe) {
      return { label: targetLabel, container: null, textarea: null, iframe: null, textareaId: null };
    }

    const textareaId = textarea ? textarea.id || textarea.name || null : null;

    return {
      label: targetLabel,
      container,
      textarea,
      iframe,
      textareaId,
    };
  };

  const found = searchInRoot(primaryRoot);
  if (found.textarea || found.iframe) {
    return found;
  }

  // Se não encontrou dentro do formulário específico, tenta no body (ex: modal/dialog PrimeFaces)
  if (!rootElement && typeof document !== 'undefined' && document.body && primaryRoot !== document.body) {
    const bodyFound = searchInRoot(document.body);
    if (bodyFound.textarea || bodyFound.iframe) {
      return bodyFound;
    }
  }

  return found;
}

/**
 * Localiza no formulário (#formRegistroAula) o bloco específico do editor de Conteúdo:
 * Encontra o label CONTEÚDO (sem atributo for) e seu container contendo o textarea oculto
 * e o iframe.cke_wysiwyg_frame do CKEditor.
 */
export function findConteudoEditorElements(rootElement?: HTMLElement | null): ConteudoEditorElements {
  return findEditorBlockByLabel(
    [
      'CONTEÚDO',
      'CONTEUDO',
      'CONTEÚDOS',
      'CONTEUDOS',
      'OBJETO DE CONHECIMENTO',
      'OBJETOS DE CONHECIMENTO',
      'CONTEÚDO MINISTRADO',
      'CONTEÚDO PROGRAMÁTICO',
      'CONTEÚDO DA AULA',
    ],
    rootElement
  );
}

/**
 * Aguarda o formulário e o CKEditor de Conteúdo (incluindo o iframe montado) ficarem prontos
 * após atualização AJAX do PrimeFaces.
 */
export async function waitForConteudoEditorReady(timeoutMs = 5000): Promise<ConteudoEditorElements> {
  const startTime = Date.now();
  while (Date.now() - startTime < timeoutMs) {
    if (typeof document !== 'undefined') {
      const isAjaxLoading = isPrimeFacesLoadingVisible();
      if (!isAjaxLoading) {
        const elements = findConteudoEditorElements();
        // Aguarda preferencialmente o iframe do CKEditor terminar de montar (não retorna cedo só com o textarea)
        if (elements.iframe) {
          try {
            const doc = elements.iframe.contentDocument;
            if (doc && doc.body && (!doc.readyState || doc.readyState === 'complete')) {
              await new Promise(r => setTimeout(r, 220));
              return findConteudoEditorElements();
            }
          } catch {
            return elements;
          }
        }
      }
    }
    await new Promise(r => setTimeout(r, 200));
  }
  return findConteudoEditorElements();
}

/**
 * Preenche um editor CKEditor isoladamente pela API e pelo DOM do iframe,
 * sincronizando o textarea associado e mantendo os demais editores inalterados.
 */
export async function setEditorValueByElements(
  elements: ConteudoEditorElements,
  content: string
): Promise<boolean> {
  if (!elements.textarea && !elements.iframe) return false;

  const formattedHtml = formatTopicForEditorHtml(content);

  // 1. Injeta script no contexto principal (MAIN world) para acessar a API do CKEditor
  if (elements.textareaId) {
    const targetId = elements.textareaId;
    const pageScript = `
      (function() {
        try {
          var targetId = ${JSON.stringify(targetId)};
          var html = ${JSON.stringify(formattedHtml)};
          if (window.CKEDITOR && window.CKEDITOR.instances) {
            var inst = window.CKEDITOR.instances[targetId];
            if (inst) {
              inst.setData(html, function() {
                try { inst.updateElement(); } catch(e) {}
              });
              return;
            }
            for (var key in window.CKEDITOR.instances) {
              if (key === targetId || key.indexOf(targetId) !== -1 || targetId.indexOf(key) !== -1) {
                window.CKEDITOR.instances[key].setData(html, function() {
                  try { window.CKEDITOR.instances[key].updateElement(); } catch(e) {}
                });
                return;
              }
            }
          }
        } catch(err) {
          console.warn('[Professor Sync] Erro no script CKEditor da página:', err);
        }
      })();
    `;
    injectScriptToPage(pageScript);
  }

  // 2. Preenche diretamente no DOM do iframe do CKEditor (editor visível)
  if (elements.iframe) {
    try {
      const doc = elements.iframe.contentDocument || elements.iframe.contentWindow?.document;
      if (doc && doc.body) {
        doc.body.innerHTML = formattedHtml;
        doc.body.dispatchEvent(new Event('input', { bubbles: true }));
        doc.body.dispatchEvent(new Event('keyup', { bubbles: true }));
        doc.body.dispatchEvent(new Event('change', { bubbles: true }));
        doc.body.dispatchEvent(new Event('blur', { bubbles: true }));
      }
    } catch (e) {
      console.warn('[Professor Sync] Acesso ao iframe do CKEditor:', e);
    }
  }

  // 3. Sincroniza o Textarea associado do JSF
  if (elements.textarea) {
    elements.textarea.value = formattedHtml;
    elements.textarea.dispatchEvent(new Event('input', { bubbles: true }));
    elements.textarea.dispatchEvent(new Event('change', { bubbles: true }));
    elements.textarea.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  return true;
}

/**
 * Preenche o editor CKEditor de Conteúdo de forma isolada, sincronizando
 * o textarea e conferindo o editor visível sem alterar os outros editores.
 */
export async function setConteudoInIescolarEditor(
  combinedTopic: string,
  rootElement?: HTMLElement | null
): Promise<{ success: boolean; elements?: ConteudoEditorElements; unmappedWarning?: string }> {
  const elements = rootElement ? findConteudoEditorElements(rootElement) : await waitForConteudoEditorReady(5000);

  if (!elements.textarea && !elements.iframe) {
    return {
      success: false,
      unmappedWarning: 'Campo de Conteúdo / Objeto de Conhecimento não localizado no formulário.',
    };
  }

  let filled = await setEditorValueByElements(elements, combinedTopic);

  // Confirmação ativa (evita corrida quando o CKEditor termina de inicializar logo após o preenchimento)
  if (!rootElement && typeof document !== 'undefined') {
    await new Promise(r => setTimeout(r, 250));
    const freshEls = findConteudoEditorElements();
    const taStripped = (freshEls.textarea?.value || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, '').trim();
    let iframeStripped = '';
    try {
      iframeStripped = (freshEls.iframe?.contentDocument?.body?.textContent || '').trim();
    } catch { }
    if (!taStripped || (freshEls.iframe && !iframeStripped)) {
      filled = await setEditorValueByElements(freshEls, combinedTopic);
      await new Promise(r => setTimeout(r, 200));
    }
  }

  // Destaca visualmente o container do editor de conteúdo
  if (elements.container) {
    elements.container.scrollIntoView({ behavior: 'smooth', block: 'center' });
    elements.container.style.transition = 'box-shadow 0.3s ease';
    elements.container.style.boxShadow = '0 0 12px rgba(52, 211, 153, 0.4)';
    setTimeout(() => {
      if (elements.container) elements.container.style.boxShadow = '';
    }, 2500);
  }

  return { success: filled, elements };
}

/**
 * Mapeia o texto livre de Metodologia da planilha para as opções reais de checkbox
 * exibidas em "METODOLOGIAS" no formulário do iEscolar Online.
 */
export function matchIescolarMethodologyLabels(
  methodologyText: string,
  availableLabels: string[],
  fallbackTopicText?: string
): string[] {
  const norm = normalizeText(`${methodologyText || ''} ${fallbackTopicText || ''}`);
  if (!norm || availableLabels.length === 0) return [];

  const matched = new Set<string>();

  const rules: Array<{ keywords: string[]; labelPatterns: string[] }> = [
    {
      keywords: ['expositiva', 'dialogada', 'explicacao', 'exposicao', 'aula oral', 'acolhida', 'apresentacao da disciplina', 'conversa', 'dialogo'],
      labelPatterns: ['aula expositiva', 'dialogada'],
    },
    {
      keywords: ['fixacao', 'exercicio', 'exercicios', 'resolucao', 'lista de problemas', 'pratica guiada', 'pratica orientada', 'pratica em duplas', 'situacoes problema', 'estudo de caso', 'atividade pratica', 'atividade impressa'],
      labelPatterns: ['atividades de fixacao'],
    },
    {
      keywords: ['verificacao', 'avaliacao', 'avaliativo', 'prova', 'sondagem', 'diagnostica', 'diagnostico', 'autoavaliacao', 'teste', 'ficha diagnostica'],
      labelPatterns: ['atividades de verificacao'],
    },
    {
      keywords: ['oficina', 'oficinas'],
      labelPatterns: ['oficinas sobre o conteudo'],
    },
    {
      keywords: ['debate', 'debates', 'roda de conversa', 'roda de resolucao', 'discussao'],
      labelPatterns: ['debates'],
    },
    {
      keywords: ['revisao', 'recuperacao', 'noa', 'devolutiva', 'novas oportunidades'],
      labelPatterns: ['noa', 'novas oportunidades'],
    },
    {
      keywords: ['laboratorio', 'laboratorial', 'laboratoriais', 'robotica'],
      labelPatterns: ['praticas laboratoriais'],
    },
    {
      keywords: ['dispositivos moveis', 'celular', 'internet', 'pesquisa em laboratorio', 'pesquisa online'],
      labelPatterns: ['pesquisa em laboratorio'],
    },
    {
      keywords: ['projeto de pesquisa', 'tema gerador', 'projeto integrador'],
      labelPatterns: ['projeto de pesquisa'],
    },
    {
      keywords: ['plataforma digital', 'software', 'aplicativo', 'ambiente virtual', 'tecnologias digitais', 'computador', 'ferramenta digital'],
      labelPatterns: ['utilizacao de plataforma digital'],
    },
    {
      keywords: ['audiovisual', 'audios visuais', 'video', 'musica', 'documentario', 'filme', 'slide', 'datashow', 'projetor'],
      labelPatterns: ['recursos audios visuais', 'audiovisual'],
    },
    {
      keywords: ['leitura de textos', 'leitura critica', 'biblioteca', 'generos textuais', 'leitura'],
      labelPatterns: ['leitura de textos'],
    },
    {
      keywords: ['seminario', 'seminarios', 'apresentacao', 'socializacao'],
      labelPatterns: ['seminarios sobre tematicas'],
    },
    {
      keywords: ['material concreto', 'cartaz', 'cartazes', 'cartoes', 'fichas', 'maquete', 'trena', 'balanca'],
      labelPatterns: ['elaboracao de material concreto'],
    },
    {
      keywords: ['gincana', 'jogo', 'jogos', 'ludico', 'ludica', 'interativo', 'desplugada', 'gamificacao', 'dinamica'],
      labelPatterns: ['gincana', 'jogo ludico'],
    },
    {
      keywords: ['palestra', 'mesa redonda', 'entrevista'],
      labelPatterns: ['palestra'],
    },
    {
      keywords: ['aula de campo', 'visita tecnica'],
      labelPatterns: ['aula de campo'],
    },
    {
      keywords: ['feira de conhecimentos', 'feira de ciencias'],
      labelPatterns: ['feira de conhecimentos'],
    },
    {
      keywords: ['juri simulado', 'teatro', 'esquete'],
      labelPatterns: ['juri simulado'],
    },
    {
      keywords: ['apresentacao cultural'],
      labelPatterns: ['apresentacao cultural'],
    },
    {
      keywords: ['esportiva', 'esportivas', 'esporte'],
      labelPatterns: ['praticas esportivas'],
    },
    {
      keywords: ['sarau'],
      labelPatterns: ['sarau literario'],
    },
  ];

  const matchPass = (textNorm: string) => {
    for (const label of availableLabels) {
      const normLabel = normalizeText(label);
      if (!normLabel || isSelectPlaceholderLabel(normLabel)) continue;
      // 1. Casamento direto se o texto da planilha citar o próprio rótulo
      if (normLabel.length >= 6 && textNorm.includes(normLabel)) {
        matched.add(label);
        continue;
      }
      // 2. Casamento pelas regras semânticas
      for (const rule of rules) {
        const labelMatchesRule = rule.labelPatterns.some(p => normLabel.includes(p));
        if (!labelMatchesRule) continue;
        if (rule.keywords.some(kw => textNorm.includes(kw))) {
          matched.add(label);
          break;
        }
      }
    }
  };

  if (methodologyText) {
    matchPass(normalizeText(methodologyText));
  }
  if (matched.size === 0 && fallbackTopicText) {
    matchPass(normalizeText(fallbackTopicText));
  }

  return Array.from(matched);
}

function isSelectPlaceholderLabel(normLabel: string): boolean {
  if (!normLabel || normLabel.length < 2) return true;
  return (
    normLabel === 'selecione' ||
    normLabel === 'selecione...' ||
    normLabel === 'todos' ||
    normLabel === 'todas' ||
    normLabel === 'nenhum' ||
    normLabel === 'nenhuma' ||
    normLabel.startsWith('selecione ')
  );
}

/**
 * Garante seleção de ao menos 1 metodologia válida em "METODOLOGIAS" mesmo quando o texto
 * da planilha é genérico ou omitido, evitando que o campo fique vazio no iEscolar.
 */
export function selectIescolarMethodologyOptions(
  methodologyText: string | undefined,
  topicText: string,
  recursosText: string | undefined,
  availableLabels: string[]
): { selected: string[]; usedFallback: boolean } {
  const validLabels = availableLabels.filter(l => !isSelectPlaceholderLabel(normalizeText(l)));
  if (validLabels.length === 0) return { selected: [], usedFallback: false };

  const primaryMatched = matchIescolarMethodologyLabels(
    methodologyText || '',
    validLabels,
    `${topicText} ${recursosText || ''}`
  );
  if (primaryMatched.length > 0) {
    return { selected: primaryMatched, usedFallback: false };
  }

  // Fallback contextualizado para nunca deixar METODOLOGIAS vazio
  const normCombined = normalizeText(`${methodologyText || ''} ${topicText} ${recursosText || ''}`);
  if (normCombined.includes('diagnost') || normCombined.includes('avaliac') || normCombined.includes('sondagem')) {
    const verif = validLabels.find(l => normalizeText(l).includes('verificacao'));
    if (verif) return { selected: [verif], usedFallback: true };
  }

  const expositiva = validLabels.find(l => {
    const nl = normalizeText(l);
    return nl.includes('expositiva') || nl.includes('dialogada');
  });
  if (expositiva) return { selected: [expositiva], usedFallback: true };

  return { selected: [validLabels[0]!], usedFallback: true };
}

const PT_STOPWORDS = new Set([
  'para', 'como', 'sobre', 'entre', 'apos', 'antes', 'durante', 'com', 'sem', 'por', 'pela', 'pelo',
  'pelas', 'pelos', 'dos', 'das', 'uma', 'uns', 'umas', 'aula', 'aulas', 'tema', 'conteudo', 'estudo',
  'uso', 'meio', 'forma', 'partir', 'atraves', 'inicial', 'iniciais', 'basica', 'basico', 'geral',
]);

/**
 * Seleciona as habilidades BNCC mais compatíveis na lista oficial de "HABILIDADES BNCC" do iEscolar.
 * 1) Tenta códigos/textos explícitos da coluna BNCC da planilha.
 * 2) Caso a planilha esteja sem BNCC ou sem código literal compatível, cruza o conteúdo/metodologia
 *    com as descrições disponíveis no menu e garante ao menos 1 habilidade quando houver opções.
 */
export function matchIescolarBnccOptions(
  bnccText: string | undefined,
  topicText: string,
  methodologyText: string | undefined,
  availableLabels: string[]
): { selected: string[]; usedFallback: boolean } {
  const validLabels = availableLabels.filter(l => !isSelectPlaceholderLabel(normalizeText(l)));
  if (validLabels.length === 0) return { selected: [], usedFallback: false };

  // 1. Casamento explícito por código BNCC (ex: EF06MA01, EF06CO01, EM13MAT101)
  if (bnccText && bnccText.trim()) {
    const explicitCodes = bnccText
      .split(/[;,\s/|]+/)
      .map(c => normalizeText(c))
      .filter(c => c.length >= 4);

    if (explicitCodes.length > 0) {
      const codeMatched = validLabels.filter(lbl => {
        const normLbl = normalizeText(lbl);
        return explicitCodes.some(code => normLbl.includes(code));
      });
      if (codeMatched.length > 0) {
        return { selected: codeMatched, usedFallback: false };
      }
    }
  }

  // 2. Pontuação semântica pelo texto de BNCC + Conteúdo + Metodologia
  const extractTokens = (txt: string): string[] =>
    normalizeText(txt)
      .split(/\s+/)
      .filter(w => w.length >= 4 && !PT_STOPWORDS.has(w));

  const queryTokens = Array.from(
    new Set(extractTokens(`${bnccText || ''} ${topicText || ''} ${methodologyText || ''}`))
  );

  if (queryTokens.length > 0) {
    const scored = validLabels
      .map(label => {
        const labelTokens = extractTokens(label);
        let score = 0;
        const matchedTokens = new Set<string>();

        for (const qt of queryTokens) {
          const qtStem = qt.length >= 5 ? qt.slice(0, 5) : qt;
          for (const lt of labelTokens) {
            if (qt === lt) {
              score += 3;
              matchedTokens.add(qt);
              break;
            }
            const ltStem = lt.length >= 5 ? lt.slice(0, 5) : lt;
            if (qt.length >= 5 && lt.length >= 5 && (qtStem === ltStem || lt.includes(qtStem) || qt.includes(ltStem))) {
              score += 2;
              matchedTokens.add(qt);
              break;
            }
          }
        }
        return { label, score, distinctHits: matchedTokens.size };
      })
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score || b.distinctHits - a.distinctHits);

    if (scored.length > 0) {
      const top = scored[0]!;
      const chosen = [top.label];
      // Inclui uma segunda habilidade se ela também tiver boa aderência (>= 65% da principal)
      if (scored[1] && scored[1].score >= Math.max(4, Math.ceil(top.score * 0.65))) {
        chosen.push(scored[1].label);
      }
      return { selected: chosen, usedFallback: true };
    }
  }

  // 3. Garantia final para não deixar HABILIDADES BNCC vazio quando o diário possui opções
  return { selected: [validLabels[0]!], usedFallback: true };
}

function escapeCssSelector(val: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(val);
  }
  return val.replace(/([ #;?%&,.+*~':"!^$[\]()=>|/@])/g, '\\$1');
}

function findLabelForCheckbox(input: HTMLInputElement, scope: ParentNode = document): HTMLElement | null {
  if (input.id) {
    const byFor = scope.querySelector<HTMLElement>(`label[for="${escapeCssSelector(input.id)}"]`);
    if (byFor) return byFor;
  }
  const chkbox = input.closest('.ui-chkbox');
  if (chkbox?.nextElementSibling?.tagName === 'LABEL') {
    return chkbox.nextElementSibling as HTMLElement;
  }
  const td = input.closest('td, div');
  const siblingTd = td?.nextElementSibling;
  if (siblingTd) {
    const lbl = siblingTd.querySelector<HTMLElement>('label');
    if (lbl) return lbl;
  }
  return null;
}

function isPrimeFacesCheckboxDisabled(input: HTMLInputElement, scope: ParentNode = document): boolean {
  if (input.disabled) return true;
  const box = input.closest('.ui-chkbox')?.querySelector<HTMLElement>('.ui-chkbox-box');
  if (box?.classList.contains('ui-state-disabled')) return true;
  const label = findLabelForCheckbox(input, scope);
  if (label?.classList.contains('ui-state-disabled')) return true;
  return false;
}

function isPrimeFacesCheckboxChecked(input: HTMLInputElement): boolean {
  if (input.checked) return true;
  const box = input.closest('.ui-chkbox')?.querySelector<HTMLElement>('.ui-chkbox-box');
  return Boolean(box?.classList.contains('ui-state-active'));
}

function setPrimeFacesCheckbox(input: HTMLInputElement, wantChecked: boolean, scope: ParentNode = document): boolean {
  if (isPrimeFacesCheckboxDisabled(input, scope)) return false;
  const isChecked = isPrimeFacesCheckboxChecked(input);
  if (isChecked === wantChecked) return true;

  const box = input.closest('.ui-chkbox')?.querySelector<HTMLElement>('.ui-chkbox-box');
  if (box) {
    box.click();
    return true;
  }
  input.click();
  return true;
}

export interface SelectCheckboxMenuMatch {
  label: HTMLElement | null;
  menu: HTMLElement | null;
  menuId: string | null;
}

export interface SelectCheckboxMenuItemInfo {
  li: HTMLElement;
  checkboxBox: HTMLElement | null;
  input: HTMLInputElement | null;
  labelEl: HTMLElement | null;
  labelText: string;
  isChecked: boolean;
  isDisabled: boolean;
}

/**
 * Localiza um componente PrimeFaces <p:selectCheckboxMenu> (.ui-selectcheckboxmenu)
 * a partir do texto do seu label (ex: "HABILIDADES BNCC", "METODOLOGIAS"),
 * sem invadir outros campos do formulário.
 */
export function findSelectCheckboxMenuByLabel(
  labelNames: string[],
  rootElement?: HTMLElement | null,
  fallbackIdHints?: string[]
): SelectCheckboxMenuMatch {
  const empty: SelectCheckboxMenuMatch = { label: null, menu: null, menuId: null };
  const primaryRoot =
    rootElement ||
    (typeof document !== 'undefined'
      ? document.querySelector<HTMLElement>('#formRegistroAula') ||
      document.querySelector<HTMLElement>('form[id*="RegistroAula"]') ||
      document.body
      : null);

  if (!primaryRoot) return empty;

  const targetNormSet = new Set(labelNames.map(n => normalizeText(n)));
  const otherFieldNorms = KNOWN_DISTINCT_EDITOR_LABELS.filter(lbl => {
    for (const t of targetNormSet) {
      if (lbl === t || lbl.includes(t) || t.includes(lbl)) return false;
    }
    return true;
  });

  const allElements = Array.from(
    primaryRoot.querySelectorAll<HTMLElement>('label, div.ui-outputlabel, span.ui-outputlabel, div, span, th, strong, b, legend')
  );
  let targetLabel: HTMLElement | null = null;

  for (const name of labelNames) {
    const targetUpper = name.trim().toUpperCase();
    const targetNorm = normalizeText(name);
    for (const el of allElements) {
      const rawText = (el.textContent || '').trim().toUpperCase();
      const normText = normalizeText(el.textContent || '');
      if (rawText === targetUpper || rawText === `${targetUpper}:` || normText === targetNorm) {
        if (el.tagName.toLowerCase() === 'label' || el.children.length <= 1) {
          targetLabel = el;
          break;
        }
      }
    }
    if (targetLabel) break;
  }

  if (!targetLabel) {
    for (const name of labelNames) {
      const targetNorm = normalizeText(name);
      for (const el of allElements) {
        const normText = normalizeText(el.textContent || '');
        if (normText.startsWith(targetNorm) && normText.length <= targetNorm.length + 25) {
          if (el.tagName.toLowerCase() === 'label' || el.children.length <= 1) {
            targetLabel = el;
            break;
          }
        }
      }
      if (targetLabel) break;
    }
  }

  const containsOtherLabel = (el: HTMLElement): boolean => {
    if (!targetLabel) return false;
    const labels = Array.from(el.querySelectorAll<HTMLElement>('label, div.ui-outputlabel, span.ui-outputlabel, legend, strong, b'));
    for (const lbl of labels) {
      if (lbl === targetLabel) continue;
      const norm = normalizeText(lbl.textContent || '');
      if (!norm || norm.length > 40) continue;
      if (otherFieldNorms.some(other => norm === other || norm.startsWith(`${other} `))) {
        return true;
      }
    }
    return false;
  };

  if (targetLabel) {
    let curr: HTMLElement | null = targetLabel.parentElement;
    let depth = 0;
    while (curr && depth < 4 && curr !== primaryRoot) {
      const menus = Array.from(curr.querySelectorAll<HTMLElement>('div.ui-selectcheckboxmenu, .ui-selectcheckboxmenu'));
      if (menus.length > 1 || containsOtherLabel(curr)) {
        break;
      }
      if (menus.length === 1) {
        const menu = menus[0]!;
        return { label: targetLabel, menu, menuId: menu.id || null };
      }
      curr = curr.parentElement;
      depth++;
    }
  }

  // Estratégia 2: busca reversa a partir de cada .ui-selectcheckboxmenu no formulário
  // (garante localizar mesmo quando o label e o menu estão em divs irmãos ou sob IDs dinâmicos como j_idt151:0:j_idt157)
  const allMenus = Array.from(
    primaryRoot.querySelectorAll<HTMLElement>('div.ui-selectcheckboxmenu, .ui-selectcheckboxmenu')
  );
  for (const menu of allMenus) {
    let anc: HTMLElement | null = menu.parentElement;
    let d = 0;
    while (anc && d < 3 && anc !== primaryRoot) {
      const siblingMenus = anc.querySelectorAll('div.ui-selectcheckboxmenu, .ui-selectcheckboxmenu');
      if (siblingMenus.length > 1) break;
      const nearbyLabels = Array.from(
        anc.querySelectorAll<HTMLElement>('label, div.ui-outputlabel, span.ui-outputlabel, strong, b')
      );
      for (const lbl of nearbyLabels) {
        if (typeof menu.contains === 'function' && menu.contains(lbl)) continue;
        const norm = normalizeText(lbl.textContent || '');
        if (!norm) continue;
        for (const t of targetNormSet) {
          if (norm === t || (norm.startsWith(t) && norm.length <= t.length + 20)) {
            return { label: lbl, menu, menuId: menu.id || null };
          }
        }
      }
      anc = anc.parentElement;
      d++;
    }
  }

  // Fallback por pistas de ID (ex: checkExperienceValues, metodologia, :0:j_idt)
  if (fallbackIdHints && fallbackIdHints.length > 0) {
    for (const hint of fallbackIdHints) {
      const hLower = hint.toLowerCase();
      const matched = allMenus.find(m => (m.id || '').toLowerCase().includes(hLower));
      if (matched) {
        return { label: targetLabel, menu: matched, menuId: matched.id || null };
      }
    }
  }

  return { label: targetLabel, menu: null, menuId: null };
}

function isPanelElementVisible(panel: HTMLElement): boolean {
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const cs = window.getComputedStyle(panel);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
  }
  const inlineStyle = (panel.getAttribute('style') || '').toLowerCase();
  if (inlineStyle.includes('display: none') || inlineStyle.includes('display:none')) return false;
  return true;
}

function findCheckboxMenuPanel(
  menu: HTMLElement,
  visibleBefore?: Set<HTMLElement>
): HTMLElement | null {
  if (typeof document === 'undefined') return null;

  if (menu.id) {
    const byId = document.getElementById(`${menu.id}_panel`);
    if (byId) return byId;
  }

  const allPanels = Array.from(document.querySelectorAll<HTMLElement>('.ui-selectcheckboxmenu-panel'));
  if (visibleBefore) {
    const newlyVisible = allPanels.find(p => !visibleBefore.has(p) && isPanelElementVisible(p));
    if (newlyVisible) return newlyVisible;
  }

  return allPanels.find(p => isPanelElementVisible(p)) || null;
}

/**
 * Extrai todos os itens selecionáveis de um painel PrimeFaces (.ui-selectcheckboxmenu-panel),
 * ignorando rigorosamente o checkbox "Selecionar todos" do cabeçalho (.ui-selectcheckboxmenu-header).
 */
export function extractSelectCheckboxMenuItems(panel: HTMLElement): SelectCheckboxMenuItemInfo[] {
  const itemNodes = Array.from(
    panel.querySelectorAll<HTMLElement>(
      '.ui-selectcheckboxmenu-items li.ui-selectcheckboxmenu-item, ul.ui-selectcheckboxmenu-items > li, .ui-selectcheckboxmenu-list li.ui-selectcheckboxmenu-item, .ui-selectcheckboxmenu-items-wrapper tbody tr'
    )
  ).filter(node => !node.closest('.ui-selectcheckboxmenu-header'));

  const items: SelectCheckboxMenuItemInfo[] = [];

  for (const li of itemNodes) {
    const checkboxBox = li.querySelector<HTMLElement>('.ui-chkbox-box');
    const input = li.querySelector<HTMLInputElement>('input[type="checkbox"]');
    const labelEl = li.querySelector<HTMLElement>('label');
    const rawText = (labelEl?.textContent || li.textContent || '').replace(/\s+/g, ' ').trim();
    if (!rawText) continue;

    const isDisabled =
      li.classList.contains('ui-state-disabled') ||
      Boolean(input?.disabled) ||
      Boolean(checkboxBox?.classList.contains('ui-state-disabled'));

    const isChecked =
      Boolean(input?.checked) ||
      Boolean(checkboxBox?.classList.contains('ui-state-active')) ||
      li.classList.contains('ui-state-highlight');

    items.push({
      li,
      checkboxBox,
      input,
      labelEl,
      labelText: rawText,
      isChecked,
      isDisabled,
    });
  }

  return items;
}

/**
 * Lê as opções disponíveis de um <p:selectCheckboxMenu> de forma segura
 * (usa o painel já presente no DOM quando disponível ou abre/fecha rapidamente).
 */
async function readSelectCheckboxMenuOptions(menu: HTMLElement): Promise<string[]> {
  let panel = findCheckboxMenuPanel(menu);
  let openedHere = false;

  if (!panel || extractSelectCheckboxMenuItems(panel).length === 0) {
    const visibleBefore = new Set(
      typeof document !== 'undefined'
        ? Array.from(document.querySelectorAll<HTMLElement>('.ui-selectcheckboxmenu-panel')).filter(isPanelElementVisible)
        : []
    );
    const trigger = menu.querySelector<HTMLElement>('.ui-selectcheckboxmenu-trigger, a, button') || menu;
    trigger.click();
    openedHere = true;
    await new Promise(r => setTimeout(r, 220));
    await waitForPrimeFacesAjaxIdle(1000);
    panel = findCheckboxMenuPanel(menu, visibleBefore);
  }

  const labels = panel
    ? extractSelectCheckboxMenuItems(panel)
      .map(it => it.labelText)
      .filter(t => !isSelectPlaceholderLabel(normalizeText(t)))
    : [];

  if (openedHere && panel && isPanelElementVisible(panel)) {
    const closeBtn = panel.querySelector<HTMLElement>('.ui-selectcheckboxmenu-close');
    if (closeBtn) {
      closeBtn.click();
    } else {
      const trigger = menu.querySelector<HTMLElement>('.ui-selectcheckboxmenu-trigger') || menu;
      trigger.click();
    }
    await new Promise(r => setTimeout(r, 120));
  }

  return labels;
}

/**
 * Abre o <p:selectCheckboxMenu>, desmarca itens fora do conjunto desejado,
 * marca os itens selecionados e fecha o painel aguardando eventual AJAX PrimeFaces.
 * Inclui retentativa automática caso o painel ainda esteja montando ou não confirme a marcação.
 */
export async function applySelectCheckboxMenuSelections(
  menu: HTMLElement,
  selectMatcher: (availableLabels: string[]) => string[],
  maxAttempts = 2
): Promise<{ foundPanel: boolean; availableCount: number; selectedLabels: string[] }> {
  const closeMenuPanel = async (panel: HTMLElement | null, trigger: HTMLElement) => {
    if (!panel || !isPanelElementVisible(panel)) return;
    const closeBtn = panel.querySelector<HTMLElement>('.ui-selectcheckboxmenu-close');
    if (closeBtn) {
      closeBtn.click();
    } else {
      trigger.click();
    }
    await new Promise(r => setTimeout(r, 120));
    if (isPanelElementVisible(panel) && typeof document !== 'undefined' && document.body) {
      document.body.click();
    }
  };

  let lastResult: { foundPanel: boolean; availableCount: number; selectedLabels: string[] } = {
    foundPanel: false,
    availableCount: 0,
    selectedLabels: [],
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const visibleBefore = new Set(
      typeof document !== 'undefined'
        ? Array.from(document.querySelectorAll<HTMLElement>('.ui-selectcheckboxmenu-panel')).filter(isPanelElementVisible)
        : []
    );

    let panel = findCheckboxMenuPanel(menu);
    const trigger = menu.querySelector<HTMLElement>('.ui-selectcheckboxmenu-trigger') || menu;

    if (!panel || !isPanelElementVisible(panel)) {
      trigger.click();
      const deadline = Date.now() + 1000;
      while (Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 140));
        panel = findCheckboxMenuPanel(menu, visibleBefore);
        if (panel && extractSelectCheckboxMenuItems(panel).length > 0 && isPanelElementVisible(panel)) {
          break;
        }
      }
      await waitForPrimeFacesAjaxIdle(800);
      if (!panel) {
        panel = findCheckboxMenuPanel(menu, visibleBefore);
      }
    }

    if (!panel || (!isPanelElementVisible(panel) && attempt < maxAttempts)) {
      lastResult = { foundPanel: Boolean(panel), availableCount: 0, selectedLabels: [] };
      if (attempt < maxAttempts) {
        await new Promise(r => setTimeout(r, 300));
        continue;
      }
      return lastResult;
    }

    const items = extractSelectCheckboxMenuItems(panel).filter(
      it => !it.isDisabled && !isSelectPlaceholderLabel(normalizeText(it.labelText))
    );

    if (items.length === 0) {
      await closeMenuPanel(panel, trigger);
      return { foundPanel: true, availableCount: 0, selectedLabels: [] };
    }

    const availableLabels = items.map(it => it.labelText);
    const desiredList = selectMatcher(availableLabels);
    const desiredNormSet = new Set(desiredList.map(d => normalizeText(d)));
    const selectedLabels: string[] = [];

    for (const item of items) {
      const wantChecked = desiredNormSet.has(normalizeText(item.labelText));
      const currentChecked =
        Boolean(item.input?.checked) ||
        Boolean(item.checkboxBox?.classList.contains('ui-state-active')) ||
        item.li.classList.contains('ui-state-highlight');

      if (wantChecked) {
        selectedLabels.push(item.labelText);
      }

      if (currentChecked !== wantChecked) {
        const clickTarget = item.checkboxBox || item.labelEl || item.input || item.li;
        clickTarget.click();
        await new Promise(r => setTimeout(r, 35));
      }
    }

    // Verifica pós-clique se ao menos um item desejado ficou realmente marcado
    const freshItems = extractSelectCheckboxMenuItems(panel).filter(
      it => !it.isDisabled && !isSelectPlaceholderLabel(normalizeText(it.labelText))
    );
    const confirmedSelected = freshItems
      .filter(it => Boolean(it.input?.checked) || Boolean(it.checkboxBox?.classList.contains('ui-state-active')) || it.li.classList.contains('ui-state-highlight'))
      .map(it => it.labelText);

    await closeMenuPanel(panel, trigger);
    await new Promise(r => setTimeout(r, 150));
    await waitForPrimeFacesAjaxIdle(1800);

    lastResult = {
      foundPanel: true,
      availableCount: items.length,
      selectedLabels: confirmedSelected.length > 0 ? confirmedSelected : selectedLabels,
    };

    if (desiredList.length === 0 || confirmedSelected.length > 0) {
      return lastResult;
    }

    if (attempt < maxAttempts) {
      await new Promise(r => setTimeout(r, 300));
    }
  }

  return lastResult;
}

function isPrimeFacesLoadingVisible(): boolean {
  if (typeof document === 'undefined') return false;

  const loadingCandidates = Array.from(
    document.querySelectorAll<HTMLElement>(
      '.modal-loading, [class*="modal-loading"], .ui-loading, #ajaxStatus, #statusDialog, .ui-blockui, .blockUI, .blockOverlay, #loading, .loading, #divLoading, [id*="loading"], [id*="Loading"], [id*="statusDialog"]'
    )
  );

  const isVisibleElement = (el: HTMLElement): boolean => {
    if (el.id && el.id.startsWith('ps-iescolar')) return false;
    const inlineStyle = (el.getAttribute('style') || '').toLowerCase().replace(/\s+/g, '');
    if (inlineStyle.includes('display:none') || inlineStyle.includes('visibility:hidden')) {
      return false;
    }
    const st = typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
      ? window.getComputedStyle(el)
      : null;
    if (st && (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') === 0)) {
      return false;
    }
    if (typeof el.getBoundingClientRect === 'function') {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return false;
    }
    return Boolean(el.offsetParent) || (st?.position === 'fixed' && st?.display !== 'none');
  };

  if (loadingCandidates.some(isVisibleElement)) {
    return true;
  }

  // Detecta também modais de status PrimeFaces (ex: p:dialog "Carregando..." / "Aguarde...")
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>('.ui-dialog'));
  for (const dlg of dialogs) {
    if (!isVisibleElement(dlg)) continue;
    const norm = normalizeText(dlg.textContent || '');
    if (norm.includes('carregando') || norm.includes('aguarde') || norm.includes('processando')) {
      return true;
    }
  }

  return false;
}

async function waitForPrimeFacesAjaxIdle(timeoutMs = 2500): Promise<void> {
  if (typeof document === 'undefined') return;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (!isPrimeFacesLoadingVisible()) return;
    await new Promise(r => setTimeout(r, 150));
  }
}

function readCheckAulasDomSummary(): { tokenCount: number; inputCount: number; count: number; signature: string } {
  if (typeof document === 'undefined') {
    return { tokenCount: 0, inputCount: 0, count: 0, signature: '' };
  }

  const tokens = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[id*="checkAulas"] .ui-selectcheckboxmenu-token, [id*="checkDisciplinas"] .ui-selectcheckboxmenu-token'
    )
  );
  if (tokens.length > 0) {
    const sig = tokens.map(t => (t.textContent || '').replace(/\s+/g, ' ').trim()).join('|');
    return { tokenCount: tokens.length, inputCount: 0, count: tokens.length, signature: sig };
  }

  const inputs = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[id*="checkAulas:"], input[id*="checkDisciplinas:"]')
  ).filter(inp => !inp.id.endsWith('_focus'));
  if (inputs.length > 0) {
    const sig = inputs
      .map(inp => {
        const lbl = findLabelForCheckbox(inp, document);
        return `${inp.id}:${isPrimeFacesCheckboxChecked(inp) ? '1' : '0'}:${(lbl?.textContent || '').trim()}`;
      })
      .join('|');
    return { tokenCount: 0, inputCount: inputs.length, count: inputs.length, signature: sig };
  }

  return { tokenCount: 0, inputCount: 0, count: 0, signature: '' };
}

/**
 * Aguarda uma atualização AJAX do PrimeFaces concluir de fato após clicar numa data
 * do calendário ou alterar "* Aula(s):", observando desconexão/mutação de nós em
 * #formRegistroAula, indicador de carregamento e montagem do iframe do CKEditor.
 * Evita preencher o formulário antigo antes de o servidor devolver o novo HTML.
 */
async function waitForFormDomSettleAfterAction(options: {
  oldForm: HTMLElement | null;
  oldConteudoTa: HTMLTextAreaElement | null;
  oldConteudoIframe: HTMLIFrameElement | null;
  oldCheckAulasSig: string;
  expectChange: boolean;
  timeoutMs?: number;
}): Promise<void> {
  if (typeof document === 'undefined') return;
  const timeoutMs = options.timeoutMs ?? 5500;

  if (typeof MutationObserver === 'undefined' || !document.body) {
    await new Promise(r => setTimeout(r, options.expectChange ? 300 : 120));
    await waitForPrimeFacesAjaxIdle(1500);
    return;
  }

  let sawDomChange = false;
  let sawLoading = false;
  let lastMutationAt = 0;
  let lastBusyAt = 0;

  const isExtensionNode = (node: Node | null): boolean => {
    if (!node || node.nodeType !== 1) return false;
    const el = node as HTMLElement;
    return Boolean(el.id?.startsWith('ps-iescolar') || el.closest?.('[id^="ps-iescolar"]'));
  };

  const observer = new MutationObserver(mutations => {
    for (const m of mutations) {
      const targetEl = m.target.nodeType === 1 ? (m.target as HTMLElement) : m.target.parentElement;
      if (isExtensionNode(targetEl)) continue;

      const inRelevantArea = Boolean(
        targetEl?.closest?.('#formRegistroAula, form[id*="RegistroAula"], .ui-selectcheckboxmenu, .ui-selectcheckboxmenu-panel') ||
        Array.from(m.addedNodes).some(
          n => !isExtensionNode(n) && n.nodeType === 1 && Boolean((n as HTMLElement).querySelector?.('#formRegistroAula, textarea, iframe.cke_wysiwyg_frame, [id*="checkAulas"]') || (n as HTMLElement).id === 'formRegistroAula')
        )
      );
      if (inRelevantArea) {
        sawDomChange = true;
        lastMutationAt = Date.now();
      }
    }
  });

  try {
    observer.observe(document.body, { childList: true, subtree: true });
    const start = Date.now();

    while (Date.now() - start < timeoutMs) {
      await new Promise(r => setTimeout(r, 120));
      const now = Date.now();
      const elapsed = now - start;

      const busy = isPrimeFacesLoadingVisible();
      if (busy) {
        sawLoading = true;
        lastBusyAt = now;
        continue;
      }

      const disconnected = Boolean(
        (options.oldForm && !options.oldForm.isConnected) ||
        (options.oldConteudoTa && !options.oldConteudoTa.isConnected) ||
        (options.oldConteudoIframe && !options.oldConteudoIframe.isConnected)
      );
      const sigChanged = readCheckAulasDomSummary().signature !== options.oldCheckAulasSig;

      if (disconnected || sigChanged) {
        if (!sawDomChange) {
          sawDomChange = true;
          lastMutationAt = now;
        }
      }

      if (sawDomChange || sawLoading) {
        const lastActivity = Math.max(lastMutationAt, lastBusyAt, start);
        if (now - lastActivity >= 480) {
          break;
        }
      } else {
        // Nenhum AJAX detectado ainda: dá margem suficiente para requisições lentas começarem
        const quietCutoff = options.expectChange ? 1800 : 650;
        if (elapsed >= quietCutoff) {
          break;
        }
      }
    }
  } finally {
    observer.disconnect();
  }

  await waitForPrimeFacesAjaxIdle(2000);
}

export interface IescolarScannedDate {
  date: string; // DD/MM/AAAA
  isoDate: string; // YYYY-MM-DD
  weekday: string;
  weekdayIndex?: number; // 0=Dom..6=Sab
  lessonsCount?: number; // Quantidade real de tempos detectados em "* Aula(s):" para este dia
  alreadyRegistered: boolean;
  isFuture: boolean;
}

export interface IescolarCalendarScanResult {
  success: boolean;
  diary: IescolarDiaryInfo;
  recommendedSheetName: string;
  year: number;
  dates: IescolarScannedDate[];
  pendingDates: IescolarScannedDate[];
  registeredDates: IescolarScannedDate[];
  futureDates: IescolarScannedDate[];
  weekdayLessonsMap?: Record<number, number>;
  weekdayLessonsSummary?: string;
  bnccOptions?: string[];
  methodologyOptions?: string[];
  detectedEditors?: string[];
  error?: string;
}

const PT_MONTHS = [
  'janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

const PT_MONTHS_LABEL = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

const PT_WEEKDAYS = [
  'Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira',
  'Quinta-feira', 'Sexta-feira', 'Sábado',
];

/**
 * Extrai mês (0..11) e ano a partir do cabeçalho do calendário PrimeFaces,
 * inclusive formatos colados como "Março2026" ou elementos <select>.
 */
export function parseCalendarMonthYear(
  titleText: string,
  monthElValue?: string | null,
  yearElValue?: string | null
): { month: number; year: number } | null {
  let month = -1;
  let year = NaN;

  if (monthElValue !== undefined && monthElValue !== null && monthElValue !== '') {
    if (/^\d+$/.test(monthElValue.trim())) {
      month = parseInt(monthElValue.trim(), 10);
    } else {
      const mNorm = normalizeText(monthElValue);
      month = PT_MONTHS.findIndex(m => mNorm.includes(m));
    }
  }

  if (yearElValue !== undefined && yearElValue !== null && yearElValue !== '') {
    const yMatch = yearElValue.match(/\d{4}/);
    if (yMatch) year = parseInt(yMatch[0], 10);
  }

  if (month === -1 || isNaN(year)) {
    const normTitle = normalizeText(titleText || '');
    if (month === -1) {
      month = PT_MONTHS.findIndex(m => normTitle.includes(m));
    }
    if (isNaN(year)) {
      const yMatch = (titleText || '').match(/(20\d{2})/);
      if (yMatch && yMatch[1]) year = parseInt(yMatch[1], 10);
    }
  }

  if (month < 0 || month > 11 || isNaN(year)) return null;
  return { month, year };
}

function readCalendarHeaderMonthYear(cal: HTMLElement): { month: number; year: number } | null {
  const monthEl = cal.querySelector<HTMLElement>('.ui-datepicker-month, .p-datepicker-month');
  const yearEl = cal.querySelector<HTMLElement>('.ui-datepicker-year, .p-datepicker-year');
  const titleEl = cal.querySelector<HTMLElement>('.ui-datepicker-title, .p-datepicker-title, .ui-datepicker-header, .p-datepicker-header');

  const monthVal = monthEl
    ? (monthEl.tagName === 'SELECT' ? (monthEl as HTMLSelectElement).value : monthEl.textContent)
    : null;
  const yearVal = yearEl
    ? (yearEl.tagName === 'SELECT' ? (yearEl as HTMLSelectElement).value : yearEl.textContent)
    : null;

  return parseCalendarMonthYear(titleEl?.textContent || '', monthVal, yearVal);
}

/**
 * Determina se uma célula <td> do calendário do iEscolar representa um dia bloqueado/sem aula.
 */
function isCalendarDayCellDisabled(cell: HTMLElement): boolean {
  if (
    cell.classList.contains('ui-datepicker-other-month') ||
    cell.classList.contains('p-datepicker-other-month') ||
    cell.classList.contains('ui-datepicker-unselectable') ||
    cell.classList.contains('ui-state-disabled') ||
    cell.classList.contains('p-disabled') ||
    cell.getAttribute('aria-disabled') === 'true'
  ) {
    return true;
  }

  const inner = cell.querySelector<HTMLElement>('a, span');
  if (!inner) return true;

  if (
    inner.classList.contains('ui-state-disabled') ||
    inner.classList.contains('p-disabled') ||
    inner.getAttribute('aria-disabled') === 'true'
  ) {
    return true;
  }

  // No jQuery UI / PrimeFaces p:calendar, dias selecionáveis são <a> e dias bloqueados são <span>
  if (inner.tagName === 'A') {
    return false;
  }

  // No PrimeFaces 11 p:datepicker, dias habilitados podem ser <span> com estilo/peso/cursor ativo
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const cs = window.getComputedStyle(inner);
    if (cs.pointerEvents === 'none') return true;
    const opacity = parseFloat(cs.opacity || '1');
    if (!isNaN(opacity) && opacity < 0.65) return true;
    const weight = parseInt(cs.fontWeight || '400', 10);
    if (cs.cursor === 'pointer' || (!isNaN(weight) && weight >= 600) || cs.fontWeight === 'bold') {
      return false;
    }
  }

  return inner.tagName !== 'A';
}

/**
 * Verifica se uma cor CSS computada (rgb/rgba) é uma cor visível não-neutra
 * (ex: o círculo azul claro usado pelo iEscolar para marcar dias com aula registrada).
 */
export function isChromaticBackgroundColor(bg: string): boolean {
  if (!bg) return false;
  const match = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!match || !match[1] || !match[2] || !match[3]) return false;
  const r = parseInt(match[1], 10);
  const g = parseInt(match[2], 10);
  const b = parseInt(match[3], 10);
  const a = match[4] !== undefined ? parseFloat(match[4]) : 1;
  if (a < 0.2) return false;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  // Branco, preto ou cinzas neutros têm max - min < 25; o círculo azul/colorido do iEscolar tem >= 25
  return max - min >= 25;
}

function isCalendarDayCellRegistered(cell: HTMLElement, dateFormatted: string, tableRegisteredDates: Set<string>): boolean {
  if (tableRegisteredDates.has(dateFormatted)) return true;
  const inner = cell.querySelector<HTMLElement>('a, span');
  const cls = `${cell.className || ''} ${inner?.className || ''}`.toLowerCase();
  const styleBg = `${cell.getAttribute('style') || ''} ${inner?.getAttribute('style') || ''}`.toLowerCase();

  if (
    cls.includes('registrad') ||
    cls.includes('has-event') ||
    cls.includes('dia-com-aula') ||
    cls.includes('aula-registrada') ||
    Boolean(cell.querySelector('.pi-check, .ui-icon-check, .fa-check'))
  ) {
    return true;
  }
  if (styleBg.includes('background') && !styleBg.includes('transparent')) {
    return true;
  }

  // Detecta o círculo azul (ou destaque colorido) aplicado por classe CSS no calendário do iEscolar
  const isTodayOrActiveOnly =
    cell.classList.contains('ui-datepicker-today') ||
    cell.classList.contains('ui-datepicker-current-day') ||
    Boolean(inner?.classList.contains('ui-state-active'));

  if (!isTodayOrActiveOnly && typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const innerBg = inner ? window.getComputedStyle(inner).backgroundColor : '';
    const cellBg = window.getComputedStyle(cell).backgroundColor;
    if (isChromaticBackgroundColor(innerBg) || isChromaticBackgroundColor(cellBg)) {
      return true;
    }
  }

  return false;
}

/**
 * Seleciona a data no calendário inline do PrimeFaces dentro de #formRegistroAula,
 * navegando entre meses/anos automaticamente (sem nunca tocar nos filtros de relatório fora do formulário).
 */
async function selectIescolarCalendarDate(
  dateStr: string,
  form: HTMLElement
): Promise<{ ok: boolean; reason?: string }> {
  const target = parseDateToMidnight(dateStr);
  if (!target) {
    return { ok: false, reason: `Data inválida: ${dateStr}` };
  }

  const targetDay = target.getDate();
  const targetMonth = target.getMonth(); // 0..11
  const targetYear = target.getFullYear();

  const getCalendar = () =>
    form.querySelector<HTMLElement>('.ui-datepicker-inline, .p-datepicker-inline, .ui-datepicker, .p-datepicker');

  let cal = getCalendar();
  if (cal) {
    let navigatedMonth = false;
    // Navega mês/ano até alcançar o mês desejado
    for (let step = 0; step < 18; step++) {
      cal = getCalendar();
      if (!cal) break;

      const cur = readCalendarHeaderMonthYear(cal);
      if (!cur) break;
      if (cur.year === targetYear && cur.month === targetMonth) break;

      const curTotal = cur.year * 12 + cur.month;
      const targetTotal = targetYear * 12 + targetMonth;
      const navBtn = curTotal > targetTotal
        ? cal.querySelector<HTMLElement>('.ui-datepicker-prev, .p-datepicker-prev, a[data-handler="prev"]')
        : cal.querySelector<HTMLElement>('.ui-datepicker-next, .p-datepicker-next, a[data-handler="next"]');

      if (!navBtn || navBtn.classList.contains('ui-state-disabled') || navBtn.classList.contains('p-disabled')) break;
      const beforeKey = `${cur.year}-${cur.month}`;
      navigatedMonth = true;
      navBtn.click();
      await new Promise(r => setTimeout(r, 350));
      await waitForPrimeFacesAjaxIdle(1500);

      const afterCal = getCalendar();
      const after = afterCal ? readCalendarHeaderMonthYear(afterCal) : null;
      if (after && `${after.year}-${after.month}` === beforeKey) break;
    }

    cal = getCalendar();
    if (cal) {
      const cells = Array.from(
        cal.querySelectorAll<HTMLElement>('.ui-datepicker-calendar td, .p-datepicker-calendar td, table[class*="calendar"] td')
      );
      for (const cell of cells) {
        if (cell.classList.contains('ui-datepicker-other-month') || cell.classList.contains('p-datepicker-other-month')) {
          continue;
        }
        const clickable = cell.querySelector<HTMLElement>('a, span');
        const txt = (clickable?.textContent || cell.textContent || '').trim();
        if (txt !== String(targetDay)) continue;

        if (isCalendarDayCellDisabled(cell)) {
          return {
            ok: false,
            reason: `A data ${dateStr} está desabilitada/indisponível no calendário deste diário.`,
          };
        }

        const isAlreadyActive =
          !navigatedMonth &&
          (cell.classList.contains('ui-datepicker-current-day') ||
            Boolean(clickable?.classList.contains('ui-state-active')));

        const beforeConteudo = findConteudoEditorElements(form);
        const beforeCheckAulas = readCheckAulasDomSummary();

        (clickable || cell).click();
        await waitForFormDomSettleAfterAction({
          oldForm: form,
          oldConteudoTa: beforeConteudo.textarea,
          oldConteudoIframe: beforeConteudo.iframe,
          oldCheckAulasSig: beforeCheckAulas.signature,
          expectChange: !isAlreadyActive,
          timeoutMs: isAlreadyActive ? 1800 : 12000,
        });
        await waitForPrimeFacesAjaxIdle(6000);
        return { ok: true };
      }
    }
  }

  // Fallback: input de data ESTRITAMENTE dentro de #formRegistroAula
  const formDateInput = form.querySelector<HTMLInputElement>(
    'input.hasDatepicker, input.ui-calendar, input[id*="data"]:not([id*="filter"]), input[name*="data"]'
  );
  if (formDateInput) {
    injectValue(formDateInput, dateStr);
    await new Promise(r => setTimeout(r, 700));
    await waitForPrimeFacesAjaxIdle(2000);
    return { ok: true };
  }

  return {
    ok: false,
    reason: 'Controle de calendário ou campo de Data não localizado dentro do formulário de Registro de Aula.',
  };
}

/**
 * Marca as caixas reais de "* Aula(s):" (formRegistroAula:checkAulas) disponíveis para a data selecionada.
 * Suporta tanto:
 * 1) PrimeFaces <p:selectCheckboxMenu multiple="true"> (chips .ui-selectcheckboxmenu-token dentro do form
 *    e painel #formRegistroAula:checkAulas_panel montado no document.body — padrão em dias com 2 ou 3 aulas);
 * 2) Checkboxes inline (input[id*="checkAulas:"]) no form ou no document.
 * Observação importante: quando o dia já vem com todas as aulas pré-marcadas (inclusive travadas com
 * ui-state-disabled), preserva a seleção sem disparar AJAX desnecessário.
 */
export async function selectIescolarCheckAulas(
  form: HTMLElement,
  targetQuantity: number
): Promise<{
  foundControl: boolean;
  total: number;
  enabled: number;
  alreadyChecked: number;
  selected: number;
  changed?: boolean;
}> {
  const safeTarget = Math.max(1, targetQuantity || 1);

  const checkAulasMenu =
    form.querySelector<HTMLElement>('.ui-selectcheckboxmenu[id*="checkAulas"], .ui-selectcheckboxmenu[id*="checkDisciplinas"]') ||
    (typeof document !== 'undefined'
      ? document.querySelector<HTMLElement>('.ui-selectcheckboxmenu[id*="checkAulas"], .ui-selectcheckboxmenu[id*="checkDisciplinas"]')
      : null) ||
    findSelectCheckboxMenuByLabel(['* AULA(S)', 'AULA(S)', 'AULAS'], form, ['checkAulas', 'checkDisciplinas']).menu;

  const readVisibleTokens = (scope: ParentNode | null): HTMLElement[] => {
    if (!scope) return [];
    const tokens = Array.from(scope.querySelectorAll<HTMLElement>('.ui-selectcheckboxmenu-token'));
    if (tokens.length > 0) return tokens;
    return Array.from(
      scope.querySelectorAll<HTMLElement>(
        '[id*="checkAulas"] .ui-selectcheckboxmenu-token, [id*="checkDisciplinas"] .ui-selectcheckboxmenu-token'
      )
    );
  };

  const visibleTokens = readVisibleTokens(checkAulasMenu || form);
  const visibleTokenCount = visibleTokens.length;

  // Caminho 1: PrimeFaces <p:selectCheckboxMenu multiple="true"> (com chips e painel no document.body)
  if (checkAulasMenu) {
    // Se os chips pré-selecionados já atingem (ou superam) a quantidade prevista da planilha, não mexe no menu
    if (visibleTokenCount >= safeTarget && visibleTokenCount > 0) {
      return {
        foundControl: true,
        total: visibleTokenCount,
        enabled: 0,
        alreadyChecked: visibleTokenCount,
        selected: visibleTokenCount,
        changed: false,
      };
    }

    // Abre o painel do checkAulas para conferir e marcar eventuais aulas adicionais disponíveis (ex: 2ª aula)
    const visibleBefore = new Set(
      typeof document !== 'undefined'
        ? Array.from(document.querySelectorAll<HTMLElement>('.ui-selectcheckboxmenu-panel')).filter(isPanelElementVisible)
        : []
    );

    let panel = findCheckboxMenuPanel(checkAulasMenu);
    const trigger = checkAulasMenu.querySelector<HTMLElement>('.ui-selectcheckboxmenu-trigger') || checkAulasMenu;
    let openedHere = false;

    if (!panel || !isPanelElementVisible(panel)) {
      trigger.click();
      openedHere = true;
      const deadline = Date.now() + 900;
      while (Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 120));
        panel = findCheckboxMenuPanel(checkAulasMenu, visibleBefore);
        if (panel && extractSelectCheckboxMenuItems(panel).length > 0 && isPanelElementVisible(panel)) {
          break;
        }
      }
      await waitForPrimeFacesAjaxIdle(800);
      if (!panel) {
        panel = findCheckboxMenuPanel(checkAulasMenu, visibleBefore);
      }
    }

    const closePanel = async () => {
      if (!panel || !isPanelElementVisible(panel)) return;
      const closeBtn = panel.querySelector<HTMLElement>('.ui-selectcheckboxmenu-close');
      if (closeBtn) {
        closeBtn.click();
      } else {
        trigger.click();
      }
      await new Promise(r => setTimeout(r, 120));
      if (isPanelElementVisible(panel) && typeof document !== 'undefined' && document.body) {
        document.body.click();
      }
    };

    const allItems = panel
      ? extractSelectCheckboxMenuItems(panel).filter(it => !isSelectPlaceholderLabel(normalizeText(it.labelText)))
      : [];

    if (allItems.length > 0) {
      const beforeConteudo = findConteudoEditorElements(form);
      const beforeSig = readCheckAulasDomSummary().signature;

      const alreadyCheckedItems = allItems.filter(it => it.isChecked);
      const enabledItems = allItems.filter(it => !it.isDisabled);
      let selected = Math.max(alreadyCheckedItems.length, visibleTokenCount);
      let clickedAny = false;

      for (const item of enabledItems) {
        if (item.isChecked) continue;
        if (selected < safeTarget) {
          const clickTarget = item.checkboxBox || item.labelEl || item.input || item.li;
          clickTarget.click();
          clickedAny = true;
          selected++;
          await new Promise(r => setTimeout(r, 60));
        }
      }

      // Re-lê os itens marcados antes de fechar
      const afterItems = panel
        ? extractSelectCheckboxMenuItems(panel).filter(it => !isSelectPlaceholderLabel(normalizeText(it.labelText)))
        : [];
      const afterCheckedCount = afterItems.filter(it => it.isChecked).length;

      if (openedHere || (panel && isPanelElementVisible(panel))) {
        await closePanel();
      }

      if (clickedAny) {
        await waitForFormDomSettleAfterAction({
          oldForm: form,
          oldConteudoTa: beforeConteudo.textarea,
          oldConteudoIframe: beforeConteudo.iframe,
          oldCheckAulasSig: beforeSig,
          expectChange: true,
          timeoutMs: 6000,
        });
        await waitForPrimeFacesAjaxIdle(4000);
      }

      const freshMenu =
        (typeof document !== 'undefined'
          ? document.querySelector<HTMLElement>('.ui-selectcheckboxmenu[id*="checkAulas"], .ui-selectcheckboxmenu[id*="checkDisciplinas"]')
          : null) || checkAulasMenu;
      const freshTokenCount = readVisibleTokens(freshMenu).length;
      const finalSelected = Math.max(freshTokenCount, afterCheckedCount, clickedAny ? selected : 0);

      return {
        foundControl: true,
        total: allItems.length,
        enabled: enabledItems.length,
        alreadyChecked: alreadyCheckedItems.length,
        selected: finalSelected,
        changed: clickedAny,
      };
    }

    if (openedHere) {
      await closePanel();
    }

    // Menu existe com chips visíveis (ex: 1 aula pré-selecionada e bloqueada sem painel aberto)
    if (visibleTokenCount > 0) {
      return {
        foundControl: true,
        total: visibleTokenCount,
        enabled: 0,
        alreadyChecked: visibleTokenCount,
        selected: visibleTokenCount,
        changed: false,
      };
    }
  }

  // Caminho 2: Inputs checkAulas/checkDisciplinas no form ou no document inteiro (painel PrimeFaces no body)
  const searchScope: ParentNode = typeof document !== 'undefined' ? document : form;
  const formAulaInputs = Array.from(
    form.querySelectorAll<HTMLInputElement>('input[id*="checkAulas:"], input[id*="checkDisciplinas:"]')
  ).filter(inp => !inp.id.endsWith('_focus'));
  const aulaInputs =
    formAulaInputs.length > 0
      ? formAulaInputs
      : Array.from(
        searchScope.querySelectorAll<HTMLInputElement>('input[id*="checkAulas:"], input[id*="checkDisciplinas:"]')
      ).filter(inp => !inp.id.endsWith('_focus'));

  if (aulaInputs.length === 0) {
    if (visibleTokenCount > 0) {
      return {
        foundControl: true,
        total: visibleTokenCount,
        enabled: 0,
        alreadyChecked: visibleTokenCount,
        selected: visibleTokenCount,
        changed: false,
      };
    }
    return { foundControl: false, total: 0, enabled: 0, alreadyChecked: 0, selected: 0, changed: false };
  }

  const alreadyCheckedInputs = aulaInputs.filter(inp => isPrimeFacesCheckboxChecked(inp));
  const enabledInputs = aulaInputs.filter(inp => !isPrimeFacesCheckboxDisabled(inp, searchScope));
  let selected = alreadyCheckedInputs.length;
  const beforeConteudo = findConteudoEditorElements(form);
  const beforeSig = readCheckAulasDomSummary().signature;

  for (const inp of enabledInputs) {
    if (isPrimeFacesCheckboxChecked(inp)) continue;
    if (selected < safeTarget) {
      if (setPrimeFacesCheckbox(inp, true, searchScope)) {
        selected++;
      }
    }
  }

  const changed = enabledInputs.length > 0 && selected > alreadyCheckedInputs.length;
  if (changed) {
    await waitForFormDomSettleAfterAction({
      oldForm: form,
      oldConteudoTa: beforeConteudo.textarea,
      oldConteudoIframe: beforeConteudo.iframe,
      oldCheckAulasSig: beforeSig,
      expectChange: true,
      timeoutMs: 3000,
    });
  }

  return {
    foundControl: true,
    total: aulaInputs.length,
    enabled: enabledInputs.length,
    alreadyChecked: alreadyCheckedInputs.length,
    selected,
    changed,
  };
}

/**
 * Identifica checkboxes dentro de #formRegistroAula que NÃO pertencem à lista de METODOLOGIAS
 * (ex: "* Aula(s):", "HABILIDADES BNCC", "Houve reposição para o dia?", "Selecionar todos").
 * Evita cliques acidentais em "Houve reposição para o dia?" que disparam reset AJAX no formulário.
 */
export function isUnrelatedMethodologyCheckbox(input: HTMLInputElement, labelText: string): boolean {
  const id = input.id || '';
  if (!id || id.endsWith('_focus')) return true;
  if (
    id.includes('checkAulas') ||
    id.includes('checkDisciplinas') ||
    id.includes('checkExperienceValues') ||
    id.includes('j_idt115') ||
    id.toLowerCase().includes('reposicao')
  ) {
    return true;
  }
  const norm = normalizeText(labelText || '');
  if (!norm || norm.length < 5 || isSelectPlaceholderLabel(norm)) return true;
  if (
    norm.includes('reposicao') ||
    norm.includes('selecionar tod') ||
    norm.includes('marcar tod') ||
    /(?:noite|manha|tarde|matutino|vespertino|noturno)\s*-?\s*aula\s*\d+/i.test(norm)
  ) {
    return true;
  }
  return false;
}

/**
 * Preenche no formulário do iEscolar rigorosamente UMA ÚNICA DATA por vez.
 * Não aciona o botão salvar: prepara os campos e deixa aberto para conferência do professor.
 */
export async function fillIescolarSingleDate(
  group: IescolarPreviewGroup,
  expectedDiary: IescolarDiaryInfo
): Promise<{
  success: boolean;
  message: string;
  unmappedWarnings?: string[];
  aulasControlFound?: boolean;
  aulasEnabled?: number;
  aulasSelected?: number;
}> {
  // 1. Verificação de Sessão Ativa
  if (
    window.location.pathname.includes('/login') ||
    document.querySelector('#formLogin, input[type="password"][id*="login"]')
  ) {
    return {
      success: false,
      message: 'Sessão do iEscolar expirada ou não autenticada. Faça login novamente no portal.',
    };
  }

  // 2. Conferência de Diário e Turma
  const currentDiary = detectIescolarDiaryInfo();
  if (
    expectedDiary.disciplina &&
    currentDiary.disciplina &&
    !normalizeText(currentDiary.disciplina).includes(normalizeText(expectedDiary.disciplina)) &&
    !normalizeText(expectedDiary.disciplina).includes(normalizeText(currentDiary.disciplina))
  ) {
    return {
      success: false,
      message: `Atenção: A disciplina da tela aberta (${currentDiary.disciplina}) difere da selecionada (${expectedDiary.disciplina}). Verifique o diário aberto antes de prosseguir.`,
    };
  }

  const getLiveForm = () =>
    document.querySelector<HTMLElement>('#formRegistroAula') ||
    document.querySelector<HTMLElement>('form[id*="RegistroAula"]') ||
    document.body;

  let form = getLiveForm();

  const unmappedWarnings: string[] = [];

  // 3. Seleção da Data no Calendário Inline dentro de #formRegistroAula (nunca fora do form)
  const dateRes = await selectIescolarCalendarDate(group.date, form);
  if (!dateRes.ok) {
    return {
      success: false,
      message: dateRes.reason || 'Controle de calendário ou campo de Data não localizado na tela do diário.',
    };
  }

  // Re-consulta #formRegistroAula pois o AJAX do PrimeFaces pode substituir o nó do formulário ao trocar de data
  form = getLiveForm();

  // 4. Seleção dos horários em "* Aula(s):" (formRegistroAula:checkAulas)
  const aulasRes = await selectIescolarCheckAulas(form, group.quantity);
  form = getLiveForm();
  if (aulasRes.foundControl) {
    if (aulasRes.selected === 0 && aulasRes.enabled === 0 && aulasRes.total > 0) {
      // No iEscolar, aula única do dia pode vir pré-selecionada e travada pelo servidor (sem aviso de erro)
      console.log(`[Professor Sync] checkAulas: ${aulasRes.total} aula(s) exibida(s) pelo iEscolar em ${group.date}.`);
    } else if (aulasRes.selected > 0 && aulasRes.selected < group.quantity) {
      unmappedWarnings.push(
        `A planilha prevê ${group.quantity} aula(s) em ${group.date}, mas o iEscolar disponibilizou ${aulasRes.selected} aula(s) neste dia.`
      );
    }
  } else {
    // Fallback legado caso alguma escola use select/input de quantidade
    const qtySelect = form.querySelector<HTMLSelectElement>(
      'select[id*="quantidade"], select[id*="qtd"], select[name*="quantidade"], select[name*="qtd"]'
    );
    const qtyInput = form.querySelector<HTMLInputElement>(
      'input[id*="quantidade"], input[id*="qtd"], input.ui-spinner-input'
    );
    let qtySet = false;
    if (qtySelect) {
      for (const opt of Array.from(qtySelect.options)) {
        if (opt.value === String(group.quantity) || opt.text.includes(String(group.quantity))) {
          opt.selected = true;
          qtySelect.dispatchEvent(new Event('change', { bubbles: true }));
          qtySet = true;
          break;
        }
      }
    } else if (qtyInput) {
      injectValue(qtyInput, String(group.quantity));
      qtySet = true;
    }
    if (!qtySet && group.quantity > 1) {
      unmappedWarnings.push(`Confira manualmente a seleção das ${group.quantity} aulas em "* Aula(s):".`);
    }
  }

  const applyBnccAndMethodologies = async (targetForm: HTMLElement) => {
    let liveForm = targetForm;

    // 5. Preenchimento de HABILIDADES BNCC (p:selectCheckboxMenu ou checkboxes em document)
    const bnccMenuMatch = findSelectCheckboxMenuByLabel(
      ['HABILIDADES BNCC', 'HABILIDADE BNCC', 'BNCC', 'HABILIDADES'],
      liveForm,
      ['checkExperienceValues', 'bncc', 'habilidade']
    );

    let bnccSelectedCount = 0;
    let bnccAvailableCount = 0;
    if (bnccMenuMatch.menu) {
      const bnccRes = await applySelectCheckboxMenuSelections(bnccMenuMatch.menu, availableLabels => {
        const match = matchIescolarBnccOptions(
          group.combinedBncc,
          group.combinedTopic,
          group.combinedMethodology,
          availableLabels
        );
        return match.selected;
      });
      bnccAvailableCount = bnccRes.availableCount;
      bnccSelectedCount = bnccRes.selectedLabels.length;
      await waitForPrimeFacesAjaxIdle(1500);
      liveForm = getLiveForm();
    } else if (typeof document !== 'undefined') {
      const bnccInputs = Array.from(
        document.querySelectorAll<HTMLInputElement>('input[id*="checkExperienceValues:"]')
      ).filter(inp => !inp.id.endsWith('_focus'));

      if (bnccInputs.length > 0) {
        const labelToInput = new Map<string, HTMLInputElement>();
        for (const inp of bnccInputs) {
          setPrimeFacesCheckbox(inp, false, document);
          const lbl = findLabelForCheckbox(inp, document);
          const txt = (lbl?.textContent || '').replace(/\s+/g, ' ').trim();
          if (txt) labelToInput.set(txt, inp);
        }
        bnccAvailableCount = labelToInput.size;

        const match = matchIescolarBnccOptions(
          group.combinedBncc,
          group.combinedTopic,
          group.combinedMethodology,
          Array.from(labelToInput.keys())
        );

        for (const lblText of match.selected) {
          const inp = labelToInput.get(lblText);
          if (inp && setPrimeFacesCheckbox(inp, true, document)) {
            bnccSelectedCount++;
          }
        }
        await waitForPrimeFacesAjaxIdle(1500);
        liveForm = getLiveForm();
      }
    }

    // 6. Preenchimento de METODOLOGIAS (p:selectCheckboxMenu oficial do iEscolar ou checkboxes inline)
    const metMenuMatch = findSelectCheckboxMenuByLabel(
      ['METODOLOGIAS', 'METODOLOGIA'],
      liveForm,
      ['metodologia', ':0:j_idt', 'j_idt147:0', 'j_idt151:0']
    );

    let checkedMetCount = 0;
    let metAvailableCount = 0;
    if (metMenuMatch.menu) {
      const metRes = await applySelectCheckboxMenuSelections(metMenuMatch.menu, availableLabels => {
        const match = selectIescolarMethodologyOptions(
          group.combinedMethodology,
          group.combinedTopic,
          group.combinedRecursos,
          availableLabels
        );
        return match.selected;
      });
      metAvailableCount = metRes.availableCount;
      checkedMetCount = metRes.selectedLabels.length;
      await waitForPrimeFacesAjaxIdle(1500);
      liveForm = getLiveForm();
    } else if (typeof document !== 'undefined') {
      const metInputs = Array.from(
        document.querySelectorAll<HTMLInputElement>(
          '#formRegistroAula input[id*="j_idt147:0:"], #formRegistroAula input[type="checkbox"], input[id*="metodologia"][type="checkbox"]'
        )
      ).filter(inp => {
        const lbl = findLabelForCheckbox(inp, document);
        const txt = (lbl?.textContent || '').replace(/\s+/g, ' ').trim();
        return !isUnrelatedMethodologyCheckbox(inp, txt);
      });

      if (metInputs.length > 0) {
        const labelToInput = new Map<string, HTMLInputElement>();
        for (const inp of metInputs) {
          setPrimeFacesCheckbox(inp, false, document);
          const lbl = findLabelForCheckbox(inp, document);
          const txt = (lbl?.textContent || '').replace(/\s+/g, ' ').trim();
          if (txt) labelToInput.set(txt, inp);
        }
        metAvailableCount = labelToInput.size;

        const match = selectIescolarMethodologyOptions(
          group.combinedMethodology,
          group.combinedTopic,
          group.combinedRecursos,
          Array.from(labelToInput.keys())
        );

        for (const lblText of match.selected) {
          const inp = labelToInput.get(lblText);
          if (inp && setPrimeFacesCheckbox(inp, true, document)) {
            checkedMetCount++;
          }
        }
        await waitForPrimeFacesAjaxIdle(1500);
        liveForm = getLiveForm();
      }
    }

    return {
      liveForm,
      bnccAvailableCount,
      bnccSelectedCount,
      metAvailableCount,
      checkedMetCount,
    };
  };

  const fillAllFormEditors = async (targetForm: HTMLElement, checkedMetCount: number) => {
    const editorWarnings: string[] = [];

    // 7. Preenchimento do Conteúdo / Objeto de Conhecimento (Localizado pelo label CONTEÚDO no formulário)
    const conteudoResult = await setConteudoInIescolarEditor(group.combinedTopic);
    if (!conteudoResult.success) {
      return { ok: false as const, conteudoResult, editorWarnings };
    }

    const liveForm = getLiveForm() || targetForm;

    // Reserva o editor de Conteúdo (e qualquer outro preenchido) para impedir sobrescrita acidental
    const claimed: EditorBlockExclude = {
      textareaIds: new Set<string>(),
      textareas: new Set<HTMLTextAreaElement>(),
      iframes: new Set<HTMLIFrameElement>(),
    };
    const claimEditor = (els?: ConteudoEditorElements) => {
      if (!els) return;
      if (els.textareaId) claimed.textareaIds!.add(els.textareaId);
      if (els.textarea) claimed.textareas!.add(els.textarea);
      if (els.iframe) claimed.iframes!.add(els.iframe);
    };
    claimEditor(conteudoResult.elements);

    // 8. Preenchimento de OUTRAS METODOLOGIAS (CKEditor próprio, se presente no formulário)
    const outrasMetElements = findEditorBlockByLabel(['OUTRAS METODOLOGIAS', 'OUTRA METODOLOGIA'], liveForm, claimed);
    if (outrasMetElements.textarea || outrasMetElements.iframe) {
      const metEditorText =
        group.combinedMethodology ||
        'Mediação pedagógica dialogada com acompanhamento contínuo dos estudantes.';
      await setEditorValueByElements(outrasMetElements, metEditorText);
      claimEditor(outrasMetElements);
    } else if (checkedMetCount === 0 && group.combinedMethodology) {
      editorWarnings.push('Metodologia não correspondeu às opções marcáveis do formulário.');
    }

    // 9. Recursos Didáticos (CKEditor próprio: RECURSOS DIDÁTICOS — preenchido sempre que o campo existir)
    const recursosText =
      group.combinedRecursos || 'Quadro branco, marcador, atividade impressa e material de apoio didático.';
    const recElements = findEditorBlockByLabel(['RECURSOS DIDÁTICOS', 'RECURSOS DIDATICOS', 'RECURSOS'], liveForm, claimed);
    if (recElements.textarea || recElements.iframe) {
      await setEditorValueByElements(recElements, recursosText);
      claimEditor(recElements);
    } else if (group.combinedRecursos) {
      const recArea = liveForm.querySelector<HTMLTextAreaElement | HTMLInputElement>(
        'textarea[id*="recurso"], textarea[name*="recurso"], textarea[id*="didatico"], input[id*="recurso"]'
      );
      if (recArea && !(recArea instanceof HTMLTextAreaElement && claimed.textareas!.has(recArea))) {
        injectValue(recArea, group.combinedRecursos);
      } else {
        editorWarnings.push('Campo de Recursos Didáticos não localizado na tela.');
      }
    }

    // 10. Atividade / Avaliação (CKEditor próprio, se existir na página — nunca fica vazio)
    const ativElements = findEditorBlockByLabel(
      ['ATIVIDADE', 'ATIVIDADES', 'AVALIAÇÃO', 'AVALIACAO'],
      liveForm,
      claimed
    );
    if (ativElements.textarea || ativElements.iframe) {
      const ativText =
        group.combinedAtividade ||
        group.combinedObservations ||
        `Atividade prática e dialogada de fixação sobre: ${group.combinedTopic.slice(0, 140)}.`;
      await setEditorValueByElements(ativElements, ativText);
      claimEditor(ativElements);
    }

    // 11. Observações (CKEditor próprio, se existir na página — nunca fica vazio)
    const obsElements = findEditorBlockByLabel(
      ['OBSERVAÇÕES', 'OBSERVACOES', 'OBSERVAÇÃO', 'OBSERVACAO'],
      liveForm,
      claimed
    );
    if (obsElements.textarea || obsElements.iframe) {
      const obsText =
        group.combinedObservations ||
        'Acompanhamento contínuo da participação e desenvolvimento dos estudantes.';
      await setEditorValueByElements(obsElements, obsText);
      claimEditor(obsElements);
    }

    return { ok: true as const, conteudoResult, editorWarnings, formUsed: liveForm };
  };

  let selectorRes = await applyBnccAndMethodologies(form);
  form = selectorRes.liveForm;

  // Garante o formulário estável antes de escrever nos CKEditors
  await waitForPrimeFacesAjaxIdle(1500);
  form = getLiveForm();

  let editorRes = await fillAllFormEditors(form, selectorRes.checkedMetCount);
  if (!editorRes.ok) {
    return {
      success: false,
      message: editorRes.conteudoResult.unmappedWarning || 'Campo de Conteúdo / Objeto de Conhecimento não localizado no formulário.',
    };
  }

  // 12. Vigia anti-limpeza tardia: se algum AJAX lento do PrimeFaces (.modal-loading) recriou #formRegistroAula
  //     logo após o preenchimento (apagando os campos), aguarda estabilizar e reaplica tudo automaticamente!
  await new Promise(r => setTimeout(r, 900));
  await waitForPrimeFacesAjaxIdle(5000);
  const postForm = getLiveForm();
  const postConteudo = findConteudoEditorElements(postForm);
  const postTaStripped = (postConteudo.textarea?.value || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, '').trim();
  let postIframeStripped = '';
  try {
    postIframeStripped = (postConteudo.iframe?.contentDocument?.body?.textContent || '').trim();
  } catch { }

  const wasWipedByLateAjax =
    postForm !== editorRes.formUsed ||
    !postTaStripped ||
    Boolean(postConteudo.iframe && !postIframeStripped);

  if (wasWipedByLateAjax) {
    console.warn('[Professor Sync] Detectada limpeza tardia do formulário pelo PrimeFaces — restaurando preenchimento...');
    await waitForPrimeFacesAjaxIdle(5000);
    await waitForConteudoEditorReady(5000);
    form = getLiveForm();
    selectorRes = await applyBnccAndMethodologies(form);
    form = selectorRes.liveForm;
    const retryEditors = await fillAllFormEditors(form, selectorRes.checkedMetCount);
    if (retryEditors.ok) {
      editorRes = retryEditors;
    }
  }

  // Só alerta se o diário realmente possuir opções cadastradas no portal e nenhuma pôde ser marcada
  if (selectorRes.bnccAvailableCount > 0 && selectorRes.bnccSelectedCount === 0) {
    unmappedWarnings.push('Não foi possível confirmar a marcação automática em Habilidades BNCC. Confira antes de salvar.');
  }
  if (selectorRes.metAvailableCount > 0 && selectorRes.checkedMetCount === 0) {
    unmappedWarnings.push('Não foi possível confirmar a marcação automática em Metodologias. Confira o seletor.');
  }
  unmappedWarnings.push(...editorRes.editorWarnings);

  // Rola suavemente para o editor de Conteúdo preenchido para facilitar conferência
  if (editorRes.conteudoResult.elements?.container) {
    editorRes.conteudoResult.elements.container.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  return {
    success: true,
    message: `Campos da aula de ${group.date} preenchidos com sucesso no iEscolar! Revise os dados e acione o botão de Gravação do sistema.`,
    unmappedWarnings,
    aulasControlFound: aulasRes.foundControl,
    aulasEnabled: aulasRes.enabled,
    aulasSelected: aulasRes.selected,
  };
}

/**
 * Localiza o botão oficial "Salvar" dentro de #formRegistroAula
 * (ex: <a id="formRegistroAula:j_idt157" class="ui-commandlink ui-widget button-geral-verde">Salvar</a>),
 * ignorando botões de toolbar do CKEditor e botões desabilitados.
 */
export function findIescolarSaveButton(rootElement?: HTMLElement | null): HTMLElement | null {
  const root =
    rootElement ||
    (typeof document !== 'undefined'
      ? document.querySelector<HTMLElement>('#formRegistroAula') ||
      document.querySelector<HTMLElement>('form[id*="RegistroAula"]') ||
      document.body
      : null);

  if (!root) return null;

  const candidates = Array.from(
    root.querySelectorAll<HTMLElement>(
      'a.button-geral-verde, a.ui-commandlink, button, input[type="submit"], a'
    )
  );

  const isValidSaveCandidate = (el: HTMLElement) => {
    const cls = (el.className || '').toLowerCase();
    if (cls.includes('cke_button') || cls.includes('ui-state-disabled') || cls.includes('p-disabled')) {
      return false;
    }
    const rawText = (el.textContent || (el as HTMLInputElement).value || '').trim();
    const norm = normalizeText(rawText);
    return norm === 'salvar' || norm === 'gravar' || norm === 'salvar aula' || norm === 'salvar registro';
  };

  // Prioridade 1: botão verde oficial do PrimeFaces/iEscolar (.button-geral-verde)
  const greenBtn = candidates.find(
    el => (el.className || '').toLowerCase().includes('button-geral-verde') && isValidSaveCandidate(el)
  );
  if (greenBtn) return greenBtn;

  // Prioridade 2: qualquer commandlink / button "Salvar" ou "Gravar" dentro do formulário
  return candidates.find(isValidSaveCandidate) || null;
}

/**
 * Garante que todos os <textarea> associados a CKEditors em #formRegistroAula contenham
 * o HTML visível do iframe (100% imune a bloqueios de CSP) e aciona o botão Salvar diretamente.
 */
async function syncEditorsAndTriggerSave(
  form: HTMLElement,
  saveBtn: HTMLElement,
  expectedConteudoHtml: string
): Promise<void> {
  // 1. Sincroniza no DOM (ISOLATED world) iframe -> textarea para cada bloco do formulário
  const textareas = Array.from(form.querySelectorAll<HTMLTextAreaElement>('textarea'));
  for (const ta of textareas) {
    const parent = ta.parentElement;
    const iframe = parent?.querySelector<HTMLIFrameElement>('iframe.cke_wysiwyg_frame');
    if (iframe) {
      try {
        const html = iframe.contentDocument?.body?.innerHTML || '';
        const stripped = html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, '').trim();
        if (stripped) {
          ta.value = html;
          ta.dispatchEvent(new Event('input', { bubbles: true }));
          ta.dispatchEvent(new Event('change', { bubbles: true }));
        }
      } catch { }
    }
  }

  // Garante que o textarea de CONTEÚDO nunca vá vazio
  const conteudoEl = findConteudoEditorElements(form);
  if (conteudoEl.textarea) {
    const stripped = conteudoEl.textarea.value.replace(/<[^>]+>/g, '').trim();
    if (!stripped && expectedConteudoHtml) {
      conteudoEl.textarea.value = expectedConteudoHtml;
      conteudoEl.textarea.dispatchEvent(new Event('input', { bubbles: true }));
      conteudoEl.textarea.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  // 2. Clique direto no botão Salvar (dispara o onclick="PrimeFaces.ab(...)" no mundo da página sem depender de <script> inline)
  saveBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
  await new Promise(r => setTimeout(r, 150));
  saveBtn.focus();
  saveBtn.click();
}

function readPrimeFacesGrowlState(): {
  hasError: boolean;
  hasSuccess: boolean;
  messages: string[];
} {
  if (typeof document === 'undefined') {
    return { hasError: false, hasSuccess: false, messages: [] };
  }
  const items = Array.from(document.querySelectorAll<HTMLElement>('.ui-growl-item, .ui-messages ul li'));
  const messages: string[] = [];
  let hasError = false;
  let hasSuccess = false;

  for (const item of items) {
    const txt = (item.textContent || '').replace(/\s+/g, ' ').trim();
    if (!txt) continue;
    messages.push(txt);

    const norm = normalizeText(txt);
    const hasErrIcon = Boolean(
      item.querySelector('.ui-growl-image-error, .ui-growl-image-fatal, .ui-messages-error-icon') ||
      item.closest('.ui-messages-error, .ui-messages-fatal')
    );
    const hasErrText =
      norm.includes('erro') ||
      norm.includes('obrigatori') ||
      norm.includes('invalido') ||
      norm.includes('falha') ||
      norm.includes('nao foi possivel') ||
      norm.includes('selecione ao menos') ||
      norm.includes('informe');

    if (hasErrIcon || hasErrText) {
      hasError = true;
    } else if (
      norm.includes('sucesso') ||
      norm.includes('salvo') ||
      norm.includes('salva') ||
      norm.includes('gravado') ||
      norm.includes('registrad')
    ) {
      hasSuccess = true;
    }
  }

  return { hasError, hasSuccess, messages };
}

/**
 * Preenche e SALVA automaticamente uma data no iEscolar Online, aguardando
 * o término do AJAX PrimeFaces e validando a gravação via tabela #dataTableRegistroAula / Growl.
 */
export async function fillAndSaveIescolarSingleDate(
  group: IescolarPreviewGroup,
  expectedDiary: IescolarDiaryInfo
): Promise<{
  success: boolean;
  saved: boolean;
  skippedAlreadyRegistered?: boolean;
  sessionExpired?: boolean;
  message: string;
}> {
  // 0. Evita duplicação caso a data já esteja registrada na tabela visível do diário
  const preTableDates = collectRegisteredDatesFromDOMTables();
  if (preTableDates.has(group.date)) {
    return {
      success: true,
      saved: false,
      skippedAlreadyRegistered: true,
      message: `Aula de ${group.date} já consta registrada no diário (pulada).`,
    };
  }

  // 1. Preenche todos os campos do formulário (data, checkAulas, metodologias, conteúdo, recursos, bncc)
  const fillRes = await fillIescolarSingleDate(group, expectedDiary);
  if (!fillRes.success) {
    const isExpired = fillRes.message.toLowerCase().includes('sessão');
    return {
      success: false,
      saved: false,
      sessionExpired: isExpired,
      message: fillRes.message,
    };
  }

  const form =
    document.querySelector<HTMLElement>('#formRegistroAula') ||
    document.querySelector<HTMLElement>('form[id*="RegistroAula"]') ||
    document.body;

  // 2. Localiza o botão Salvar oficial do formulário
  const saveBtn = findIescolarSaveButton(form);
  if (!saveBtn) {
    return {
      success: false,
      saved: false,
      message: `Campos de ${group.date} preenchidos, mas o botão "Salvar" não foi localizado no formulário.`,
    };
  }

  // Captura estado anterior do Growl para distinguir mensagens novas
  const beforeGrowlText = readPrimeFacesGrowlState().messages.join('|');
  const expectedConteudoHtml = formatTopicForEditorHtml(group.combinedTopic);

  // 3. Sincroniza textareas dos CKEditors (imune a CSP) e dispara o clique direto em Salvar
  await syncEditorsAndTriggerSave(form, saveBtn, expectedConteudoHtml);

  // 4. Aguarda resposta AJAX do PrimeFaces (showLoading -> hideLoading) e confirma gravação
  await new Promise(r => setTimeout(r, 1200));
  await waitForPrimeFacesAjaxIdle(6000);

  const deadline = Date.now() + 7000;
  while (Date.now() < deadline) {
    if (
      window.location.pathname.includes('/login') ||
      document.querySelector('#formLogin, input[type="password"][id*="login"]')
    ) {
      return {
        success: false,
        saved: false,
        sessionExpired: true,
        message: 'Sessão do iEscolar expirou durante o salvamento. Faça login novamente.',
      };
    }

    // Verificação 1 (mais forte): data apareceu na tabela #dataTableRegistroAula
    const postTableDates = collectRegisteredDatesFromDOMTables();
    if (postTableDates.has(group.date)) {
      return {
        success: true,
        saved: true,
        message: `Aula de ${group.date} salva e confirmada no diário!`,
      };
    }

    // Verificação 2: Growl do PrimeFaces (sucesso ou erro de validação)
    const growl = readPrimeFacesGrowlState();
    const growlChanged = growl.messages.join('|') !== beforeGrowlText && growl.messages.length > 0;
    if (growlChanged && growl.hasError) {
      return {
        success: false,
        saved: false,
        message: `iEscolar retornou erro ao salvar ${group.date}: ${growl.messages.join(' • ')}`,
      };
    }
    if (growlChanged && growl.hasSuccess) {
      return {
        success: true,
        saved: true,
        message: `Aula de ${group.date} salva com sucesso (${growl.messages[0]})!`,
      };
    }

    await new Promise(r => setTimeout(r, 400));
    await waitForPrimeFacesAjaxIdle(1500);
  }

  const postGrowl = readPrimeFacesGrowlState();
  if (postGrowl.hasError) {
    return {
      success: false,
      saved: false,
      message: `Erro do iEscolar em ${group.date}: ${postGrowl.messages.join(' • ')}`,
    };
  }

  const growlHint = postGrowl.messages.length > 0 ? ` (Aviso do portal: ${postGrowl.messages.join(' • ')})` : '';
  return {
    success: false,
    saved: false,
    message: `Não foi possível confirmar o salvamento de ${group.date} na tabela do iEscolar.${growlHint}`,
  };
}

export interface IescolarBatchQueueState {
  active: boolean;
  diaryKey: string;
  diary: IescolarDiaryInfo;
  total: number;
  processedCount: number;
  savedCount: number;
  skippedCount: number;
  failCount: number;
  consecutiveFailures: number;
  currentDateAttempts: number;
  pendingGroups: IescolarPreviewGroup[];
  inFlightDate?: string;
  inFlightGroup?: IescolarPreviewGroup;
  logs: Array<{ date: string; status: 'saved' | 'skipped' | 'error'; detail: string }>;
  startedAt: number;
}

export const IESCOLAR_MAX_ATTEMPTS_PER_DATE = 3;

/**
 * Decide se uma aula que falhou deve ser tentada novamente (até 3 tentativas)
 * ou contabilizada como falha definitiva para avançar à próxima data.
 */
export function decideBatchRetryOutcome(
  currentAttempts: number,
  maxAttempts = IESCOLAR_MAX_ATTEMPTS_PER_DATE
): { shouldRetry: boolean; nextAttempt: number } {
  const nextAttempt = currentAttempts + 1;
  return {
    shouldRetry: nextAttempt < maxAttempts,
    nextAttempt,
  };
}

const IESCOLAR_BATCH_QUEUE_KEY = 'ps_iescolar_batch_queue';
const IESCOLAR_CONFIRMED_KEY = 'iescolarConfirmedDatesByDiary_v2';
let activeBatchAbortFlag = false;

function storageGetAsync<T = any>(keys: string[]): Promise<T> {
  return new Promise(resolve => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
      resolve({} as T);
      return;
    }
    chrome.storage.local.get(keys, res => resolve((res || {}) as T));
  });
}

function storageSetAsync(items: Record<string, any>): Promise<void> {
  return new Promise(resolve => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
      resolve();
      return;
    }
    chrome.storage.local.set(items, () => resolve());
  });
}

function storageRemoveAsync(keys: string | string[]): Promise<void> {
  return new Promise(resolve => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
      resolve();
      return;
    }
    chrome.storage.local.remove(keys, () => resolve());
  });
}

async function addConfirmedDatesForDiary(diaryKey: string, datesToAdd: string[]): Promise<void> {
  if (!datesToAdd.length) return;
  const res = await storageGetAsync<Record<string, any>>([IESCOLAR_CONFIRMED_KEY]);
  const map: Record<string, string[]> = res[IESCOLAR_CONFIRMED_KEY] || {};
  const set = new Set<string>(map[diaryKey] || []);
  datesToAdd.forEach(d => set.add(d));
  map[diaryKey] = Array.from(set);
  await storageSetAsync({ [IESCOLAR_CONFIRMED_KEY]: map });
}

/**
 * Reconcilia uma data que estava "em voo" (Salvar clicado imediatamente antes do recarregamento da página).
 */
export function reconcileInFlightBatchDate(
  queue: IescolarBatchQueueState,
  tableDates: Set<string>,
  growl: { hasError: boolean; hasSuccess: boolean; messages: string[] }
): { confirmedDate?: string; status: 'saved' | 'error'; detail: string } {
  const dateStr = queue.inFlightDate || '';
  if (!dateStr) {
    return { status: 'error', detail: 'Nenhuma data em voo.' };
  }

  if (tableDates.has(dateStr)) {
    return {
      confirmedDate: dateStr,
      status: 'saved',
      detail: `Salva e confirmada na tabela do iEscolar após atualização da página!`,
    };
  }

  if (growl.hasError) {
    return {
      status: 'error',
      detail: `iEscolar reportou erro: ${growl.messages.join(' • ')}`,
    };
  }

  if (growl.hasSuccess) {
    return {
      confirmedDate: dateStr,
      status: 'saved',
      detail: growl.messages[0] ? `Salva (${growl.messages[0]})` : 'Salva com sucesso.',
    };
  }

  // Confirmação estrita: se não apareceu na tabela nem houve mensagem de sucesso, não assume como salva!
  return {
    status: 'error',
    detail: `Data ${dateStr} não apareceu na tabela #dataTableRegistroAula após atualização (será reenviada).`,
  };
}

function renderIescolarBatchHud(
  queue: IescolarBatchQueueState,
  statusText: string,
  finished = false,
  stoppedByUser = false
) {
  if (typeof document === 'undefined') return;
  let hud = document.getElementById('ps-iescolar-batch-hud');
  if (!hud) {
    hud = document.createElement('div');
    hud.id = 'ps-iescolar-batch-hud';
    hud.style.cssText = `
      position: fixed;
      top: 18px;
      right: 18px;
      width: 390px;
      max-width: 92vw;
      z-index: 999999999;
      background: #09090b;
      border: 1px solid rgba(52, 211, 153, 0.45);
      border-radius: 12px;
      box-shadow: 0 18px 42px rgba(0, 0, 0, 0.8), 0 0 22px rgba(52, 211, 153, 0.18);
      font-family: system-ui, -apple-system, sans-serif;
      color: #f4f4f5;
      overflow: hidden;
    `;
    document.body.appendChild(hud);
  }

  const doneCount = queue.savedCount + queue.skippedCount + queue.failCount;
  const pct = queue.total > 0 ? Math.min(100, Math.round((doneCount / queue.total) * 100)) : 0;

  hud.innerHTML = `
    <div style="padding: 11px 14px; background: #18181b; border-bottom: 1px solid #27272a; display: flex; justify-content: space-between; align-items: center;">
      <div>
        <div style="font-size: 12px; font-weight: 700; color: #f4f4f5;">
          ${finished ? (stoppedByUser ? '⏹️ Lote Interrompido' : '🎉 Salvamento em Lote Concluído!') : '🚀 Salvando Aulas no iEscolar...'}
        </div>
        <div style="font-size: 10px; color: #38bdf8; font-weight: 600;">${queue.diary.label}</div>
      </div>
      ${finished ? `<button id="ps-hud-close" style="background: transparent; border: none; color: #a1a1aa; font-size: 18px; cursor: pointer;">&times;</button>` : ''}
    </div>
    <div style="padding: 12px 14px; display: flex; flex-direction: column; gap: 8px;">
      <div style="display: flex; justify-content: space-between; font-size: 11px; color: #e4e4e7;">
        <span>${statusText}</span>
        <strong>${doneCount}/${queue.total} (${pct}%)</strong>
      </div>
      <div style="width: 100%; height: 7px; background: #27272a; border-radius: 999px; overflow: hidden;">
        <div style="width: ${pct}%; height: 100%; background: linear-gradient(90deg, #0284c7, #34d399); transition: width 0.25s ease;"></div>
      </div>
      <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px;">
        <div style="background: rgba(52, 211, 153, 0.12); border: 1px solid rgba(52, 211, 153, 0.28); border-radius: 6px; padding: 5px; text-align: center;">
          <span style="font-size: 9px; color: #a1a1aa; display: block;">✅ Salvas</span>
          <strong style="color: #34d399; font-size: 14px;">${queue.savedCount}</strong>
        </div>
        <div style="background: rgba(56, 189, 248, 0.12); border: 1px solid rgba(56, 189, 248, 0.28); border-radius: 6px; padding: 5px; text-align: center;">
          <span style="font-size: 9px; color: #a1a1aa; display: block;">⏭️ Já no Diário</span>
          <strong style="color: #38bdf8; font-size: 14px;">${queue.skippedCount}</strong>
        </div>
        <div style="background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.28); border-radius: 6px; padding: 5px; text-align: center;">
          <span style="font-size: 9px; color: #a1a1aa; display: block;">⚠️ Falhas</span>
          <strong style="color: #f87171; font-size: 14px;">${queue.failCount}</strong>
        </div>
      </div>
      <div style="max-height: 120px; overflow-y: auto; background: #141416; border: 1px solid #27272a; border-radius: 6px; padding: 6px; font-size: 10px;">
        ${queue.logs.length === 0
      ? `<span style="color: #71717a;">Aguardando confirmação da primeira aula...</span>`
      : queue.logs.slice(-6).reverse().map(l => {
        const col = l.status === 'saved' ? '#34d399' : l.status === 'skipped' ? '#38bdf8' : '#f87171';
        const ico = l.status === 'saved' ? '✅' : l.status === 'skipped' ? '⏭️' : '⚠️';
        return `<div style="color: ${col}; padding: 2px 0; border-bottom: 1px solid #1f1f23;"><strong>${ico} ${l.date}:</strong> ${l.detail}</div>`;
      }).join('')}
      </div>
      <div style="display: flex; justify-content: flex-end; gap: 6px;">
        ${!finished ? `
          <button id="ps-hud-stop" style="padding: 6px 12px; border-radius: 6px; background: #dc2626; color: #fff; border: none; font-size: 11px; font-weight: 700; cursor: pointer;">
            ⏹️ Parar Lote
          </button>
        ` : `
          <button id="ps-hud-close-btn" style="padding: 6px 12px; border-radius: 6px; background: #0284c7; color: #fff; border: none; font-size: 11px; font-weight: 700; cursor: pointer;">
            Fechar
          </button>
        `}
      </div>
    </div>
  `;

  hud.querySelector('#ps-hud-stop')?.addEventListener('click', async () => {
    activeBatchAbortFlag = true;
    await storageRemoveAsync(IESCOLAR_BATCH_QUEUE_KEY);
    renderIescolarBatchHud(queue, 'Fila cancelada pelo professor.', true, true);
  });

  const closeHud = () => hud?.remove();
  hud.querySelector('#ps-hud-close')?.addEventListener('click', closeHud);
  hud.querySelector('#ps-hud-close-btn')?.addEventListener('click', closeHud);
}

/**
 * Executa a fila de salvamento automático de forma resiliente a recarregamentos completos da página.
 * Persiste o estado ANTES de clicar em "Salvar", para retomar automaticamente na próxima aula após o reload!
 */
async function runIescolarPersistentBatch(queue: IescolarBatchQueueState): Promise<void> {
  activeBatchAbortFlag = false;

  while (queue.active && queue.pendingGroups.length > 0 && !activeBatchAbortFlag) {
    if (
      window.location.pathname.includes('/login') ||
      document.querySelector('#formLogin, input[type="password"][id*="login"]')
    ) {
      queue.active = false;
      queue.logs.push({ date: '-', status: 'error', detail: 'Sessão expirada no iEscolar. Lote interrompido.' });
      await storageRemoveAsync(IESCOLAR_BATCH_QUEUE_KEY);
      renderIescolarBatchHud(queue, 'Sessão expirada.', true, false);
      return;
    }

    const nextGroup = queue.pendingGroups[0];
    if (!nextGroup) continue;
    const attemptNumber = (queue.currentDateAttempts || 0) + 1;
    const attemptBadge = attemptNumber > 1 ? ` (tentativa ${attemptNumber}/${IESCOLAR_MAX_ATTEMPTS_PER_DATE})` : '';
    renderIescolarBatchHud(queue, `⏳ Preenchendo ${nextGroup.date}${attemptBadge}...`);

    // 1. Verifica se já está registrada na tabela antes de preencher
    const preTableDates = collectRegisteredDatesFromDOMTables();
    if (preTableDates.has(nextGroup.date)) {
      queue.pendingGroups.shift();
      queue.currentDateAttempts = 0;
      queue.processedCount++;
      queue.skippedCount++;
      queue.consecutiveFailures = 0;
      queue.logs.push({ date: nextGroup.date, status: 'skipped', detail: 'Já registrada na tabela do diário.' });
      await addConfirmedDatesForDiary(queue.diaryKey, [nextGroup.date]);
      await storageSetAsync({ [IESCOLAR_BATCH_QUEUE_KEY]: queue });
      renderIescolarBatchHud(queue, `⏭️ ${nextGroup.date} já estava registrada.`);
      continue;
    }

    const handleAttemptFailure = async (
      failedGroup: IescolarPreviewGroup,
      reason: string,
      alreadyShifted: boolean,
      isSessionExpired = false
    ): Promise<'stop' | 'continue'> => {
      if (isSessionExpired) {
        queue.active = false;
        queue.inFlightDate = undefined;
        queue.inFlightGroup = undefined;
        queue.failCount++;
        queue.logs.push({ date: failedGroup.date, status: 'error', detail: reason });
        await storageRemoveAsync(IESCOLAR_BATCH_QUEUE_KEY);
        renderIescolarBatchHud(queue, 'Sessão expirada.', true, false);
        return 'stop';
      }

      const retry = decideBatchRetryOutcome(queue.currentDateAttempts || 0);
      if (retry.shouldRetry) {
        // Reenfileira na frente para tentar novamente a mesma aula (até 3 tentativas)
        if (alreadyShifted) {
          queue.pendingGroups.unshift(failedGroup);
        }
        queue.currentDateAttempts = retry.nextAttempt;
        queue.inFlightDate = undefined;
        queue.inFlightGroup = undefined;
        queue.logs.push({
          date: failedGroup.date,
          status: 'error',
          detail: `Tentativa ${retry.nextAttempt}/${IESCOLAR_MAX_ATTEMPTS_PER_DATE} falhou (${reason}). Reenviando...`,
        });
        await storageSetAsync({ [IESCOLAR_BATCH_QUEUE_KEY]: queue });
        renderIescolarBatchHud(
          queue,
          `🔁 Reenviando ${failedGroup.date} (tentativa ${retry.nextAttempt + 1}/${IESCOLAR_MAX_ATTEMPTS_PER_DATE})...`
        );
        await new Promise(r => setTimeout(r, 1400));
        return 'continue';
      }

      // Esgotou as 3 tentativas para esta aula -> registra falha definitiva e pula para a próxima
      if (!alreadyShifted) {
        queue.pendingGroups.shift();
      }
      queue.currentDateAttempts = 0;
      queue.inFlightDate = undefined;
      queue.inFlightGroup = undefined;
      queue.processedCount++;
      queue.failCount++;
      queue.consecutiveFailures++;
      queue.logs.push({
        date: failedGroup.date,
        status: 'error',
        detail: `Falhou após ${IESCOLAR_MAX_ATTEMPTS_PER_DATE} tentativas (${reason}). Pulando para a próxima.`,
      });
      await storageSetAsync({ [IESCOLAR_BATCH_QUEUE_KEY]: queue });
      renderIescolarBatchHud(queue, `⚠️ ${failedGroup.date} pulada após ${IESCOLAR_MAX_ATTEMPTS_PER_DATE} tentativas.`);

      if (queue.consecutiveFailures >= 3) {
        queue.active = false;
        await storageRemoveAsync(IESCOLAR_BATCH_QUEUE_KEY);
        renderIescolarBatchHud(queue, 'Interrompido após 3 datas seguidas falharem.', true, false);
        return 'stop';
      }
      await new Promise(r => setTimeout(r, 1000));
      return 'continue';
    };

    // 2. Preenche os campos da aula
    const fillRes = await fillIescolarSingleDate(nextGroup, queue.diary);
    if (activeBatchAbortFlag) break;

    if (!fillRes.success) {
      const action = await handleAttemptFailure(
        nextGroup,
        fillRes.message,
        false,
        fillRes.message.toLowerCase().includes('sessão')
      );
      if (action === 'stop') return;
      continue;
    }

    const form =
      document.querySelector<HTMLElement>('#formRegistroAula') ||
      document.querySelector<HTMLElement>('form[id*="RegistroAula"]') ||
      document.body;

    const saveBtn = findIescolarSaveButton(form);
    if (!saveBtn) {
      const action = await handleAttemptFailure(nextGroup, 'Botão "Salvar" não encontrado no formulário.', false);
      if (action === 'stop') return;
      continue;
    }

    // 3. CRÍTICO: Remove a aula da fila e grava inFlightGroup no chrome.storage ANTES de clicar em Salvar!
    // Se o iEscolar recarregar a página inteira no Salvar, o resumeIescolarBatchIfActive() reconcilia e continua!
    queue.pendingGroups.shift();
    queue.inFlightDate = nextGroup.date;
    queue.inFlightGroup = nextGroup;
    await storageSetAsync({ [IESCOLAR_BATCH_QUEUE_KEY]: queue });
    renderIescolarBatchHud(queue, `💾 Salvando ${nextGroup.date}${attemptBadge}...`);

    const beforeGrowlText = readPrimeFacesGrowlState().messages.join('|');
    const expectedHtml = formatTopicForEditorHtml(nextGroup.combinedTopic);

    await syncEditorsAndTriggerSave(form, saveBtn, expectedHtml);

    // 4. Caso a página NÃO recarregue (AJAX puro), aguarda e confirma no DOM atual
    await new Promise(r => setTimeout(r, 1400));
    await waitForPrimeFacesAjaxIdle(6000);
    if (activeBatchAbortFlag) break;

    let confirmed = false;
    let errorDetail = '';
    const deadline = Date.now() + 6500;
    while (Date.now() < deadline && !activeBatchAbortFlag) {
      const postTableDates = collectRegisteredDatesFromDOMTables();
      if (postTableDates.has(nextGroup.date)) {
        confirmed = true;
        break;
      }
      const growl = readPrimeFacesGrowlState();
      const growlChanged = growl.messages.join('|') !== beforeGrowlText && growl.messages.length > 0;
      if (growlChanged && growl.hasError) {
        errorDetail = growl.messages.join(' • ');
        break;
      }
      if (growlChanged && growl.hasSuccess) {
        confirmed = true;
        break;
      }
      await new Promise(r => setTimeout(r, 350));
      await waitForPrimeFacesAjaxIdle(1500);
    }

    if (activeBatchAbortFlag) break;

    if (confirmed) {
      queue.inFlightDate = undefined;
      queue.inFlightGroup = undefined;
      queue.currentDateAttempts = 0;
      queue.processedCount++;
      queue.savedCount++;
      queue.consecutiveFailures = 0;
      queue.logs.push({ date: nextGroup.date, status: 'saved', detail: 'Salva e confirmada no diário!' });
      await addConfirmedDatesForDiary(queue.diaryKey, [nextGroup.date]);
      await storageSetAsync({ [IESCOLAR_BATCH_QUEUE_KEY]: queue });
      renderIescolarBatchHud(queue, `✅ ${nextGroup.date} salva!`);
      if (queue.pendingGroups.length > 0 && !activeBatchAbortFlag) {
        await new Promise(r => setTimeout(r, 1100));
      }
    } else {
      const action = await handleAttemptFailure(
        nextGroup,
        errorDetail || 'Conteúdo não confirmado na tabela do iEscolar',
        true
      );
      if (action === 'stop') return;
    }
  }

  if (activeBatchAbortFlag) return;

  queue.active = false;
  queue.inFlightDate = undefined;
  queue.inFlightGroup = undefined;
  queue.currentDateAttempts = 0;
  await storageRemoveAsync(IESCOLAR_BATCH_QUEUE_KEY);
  renderIescolarBatchHud(queue, '✅ Todas as aulas da fila foram processadas!', true, false);
  showIescolarToast(
    `🎉 Lote concluído: ${queue.savedCount} salva(s), ${queue.skippedCount} já no diário, ${queue.failCount} falha(s).`,
    queue.failCount > 0 && queue.savedCount === 0 ? 'error' : 'success'
  );
}

/**
 * Retoma automaticamente a fila de salvamento em lote após o recarregamento de página
 * disparado pelo iEscolar ao gravar cada aula.
 */
export async function resumeIescolarBatchIfActive(): Promise<void> {
  if (typeof document === 'undefined' || typeof chrome === 'undefined' || !chrome.storage?.local) return;

  const res = await storageGetAsync<Record<string, any>>([IESCOLAR_BATCH_QUEUE_KEY]);
  const queue: IescolarBatchQueueState | undefined = res[IESCOLAR_BATCH_QUEUE_KEY];
  if (!queue || !queue.active) return;

  // Descarta fila expirada (> 30 min)
  if (Date.now() - (queue.startedAt || 0) > 30 * 60 * 1000) {
    await storageRemoveAsync(IESCOLAR_BATCH_QUEUE_KEY);
    return;
  }

  // Se caiu no login ou saiu da tela de Registro de Aula, encerra com segurança
  const screen = detectIescolarScreen();
  if (screen === 'login' || (screen !== 'registro_aula' && !document.querySelector('#formRegistroAula'))) {
    await storageRemoveAsync(IESCOLAR_BATCH_QUEUE_KEY);
    showIescolarToast('⏹️ Lote do iEscolar interrompido porque a página saiu do Registro de Aula.', 'info');
    return;
  }

  // Confere se ainda estamos no mesmo diário
  const currentDiary = detectIescolarDiaryInfo();
  if (
    queue.diary.disciplina &&
    currentDiary.disciplina &&
    !normalizeText(currentDiary.disciplina).includes(normalizeText(queue.diary.disciplina)) &&
    !normalizeText(queue.diary.disciplina).includes(normalizeText(currentDiary.disciplina))
  ) {
    await storageRemoveAsync(IESCOLAR_BATCH_QUEUE_KEY);
    showIescolarToast('⏹️ Lote interrompido: o diário aberto mudou.', 'info');
    return;
  }

  // Aguarda CKEditor e tabela terminarem de inicializar após o reload
  await waitForPrimeFacesAjaxIdle(3000);
  await waitForConteudoEditorReady(3500);

  // Reconcilia a aula cujo "Salvar" disparou o recarregamento da página
  if (queue.inFlightDate) {
    const tableDates = collectRegisteredDatesFromDOMTables();
    const growl = readPrimeFacesGrowlState();
    const rec = reconcileInFlightBatchDate(queue, tableDates, growl);

    if (rec.status === 'saved' && rec.confirmedDate) {
      queue.savedCount++;
      queue.processedCount++;
      queue.currentDateAttempts = 0;
      queue.consecutiveFailures = 0;
      queue.logs.push({ date: rec.confirmedDate, status: 'saved', detail: rec.detail });
      await addConfirmedDatesForDiary(queue.diaryKey, [rec.confirmedDate]);
    } else {
      const retry = decideBatchRetryOutcome(queue.currentDateAttempts || 0);
      if (retry.shouldRetry && queue.inFlightGroup) {
        queue.pendingGroups.unshift(queue.inFlightGroup);
        queue.currentDateAttempts = retry.nextAttempt;
        queue.logs.push({
          date: queue.inFlightDate,
          status: 'error',
          detail: `Tentativa ${retry.nextAttempt}/${IESCOLAR_MAX_ATTEMPTS_PER_DATE} falhou (${rec.detail}). Reenviando...`,
        });
      } else {
        queue.failCount++;
        queue.processedCount++;
        queue.currentDateAttempts = 0;
        queue.consecutiveFailures++;
        queue.logs.push({
          date: queue.inFlightDate,
          status: 'error',
          detail: `Falhou após ${IESCOLAR_MAX_ATTEMPTS_PER_DATE} tentativas (${rec.detail}).`,
        });
      }
    }
    queue.inFlightDate = undefined;
    queue.inFlightGroup = undefined;
    await storageSetAsync({ [IESCOLAR_BATCH_QUEUE_KEY]: queue });
  }

  // Se era a última aula da fila, finaliza com resumo!
  if (queue.pendingGroups.length === 0 || queue.consecutiveFailures >= 3) {
    queue.active = false;
    await storageRemoveAsync(IESCOLAR_BATCH_QUEUE_KEY);
    renderIescolarBatchHud(
      queue,
      queue.consecutiveFailures >= 3 ? 'Interrompido após falhas seguidas.' : '✅ Todas as aulas da fila foram salvas!',
      true,
      false
    );
    showIescolarToast(
      `🎉 Lote concluído: ${queue.savedCount} salva(s), ${queue.skippedCount} já no diário, ${queue.failCount} falha(s).`,
      'success'
    );
    return;
  }

  // Continua automaticamente para a próxima aula pendente!
  const nextPendingDate = queue.pendingGroups[0]?.date ?? '';
  renderIescolarBatchHud(queue, `🔄 Página atualizada! Continuando para ${nextPendingDate}...`);
  await new Promise(r => setTimeout(r, 900));
  await runIescolarPersistentBatch(queue);
}

/**
 * Injeta valor em elemento disparando eventos nativos para o JSF / PrimeFaces
 */
function injectValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  el.focus();
  const prototype = Object.getPrototypeOf(el);
  const valueSetter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  if (valueSetter) {
    valueSetter.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.dispatchEvent(new Event('blur', { bubbles: true }));
}

/**
 * Renderiza o modal completo de prévia e auditoria para o iEscolar
 */
export function showIescolarPreviewModal(
  savedSheets: ParsedWorkbookSheet[],
  onClose?: () => void
) {
  const existing = document.getElementById('ps-iescolar-modal-overlay');
  if (existing) existing.remove();

  const diaryInfo = detectIescolarDiaryInfo();
  const domRegisteredData = detectIescolarRegisteredDates();
  const matchResult = findMatchingSheetForIescolar(savedSheets, diaryInfo);

  const diaryStorageKey =
    normalizeText(`${diaryInfo.disciplina || ''}-${diaryInfo.serie || ''}-${diaryInfo.turma || ''}-${diaryInfo.turno || ''}`) ||
    'default';

  const locallyFilledDates = new Set<string>();
  let activeFilter: 'pending' | 'done' = 'pending';
  const batchExcludedDates = new Set<string>();
  let isBatchRunning = false;
  let stopBatchRequested = false;
  let batchProgressState: {
    current: number;
    total: number;
    currentDate: string;
    savedCount: number;
    skippedCount: number;
    failCount: number;
    logs: Array<{ date: string; status: 'saved' | 'skipped' | 'error'; detail: string }>;
    finished: boolean;
  } | null = null;

  const getMergedRegisteredData = () => {
    const mergedDates = new Set<string>(domRegisteredData.dates);
    locallyFilledDates.forEach(d => mergedDates.add(d));
    return {
      dates: mergedDates,
      uncertainDates: domRegisteredData.uncertainDates,
    };
  };

  const persistDiaryFilledDates = () => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    chrome.storage.local.get(['iescolarConfirmedDatesByDiary_v2'], res => {
      const map: Record<string, string[]> = res.iescolarConfirmedDatesByDiary_v2 || {};
      const combined = new Set<string>(map[diaryStorageKey] || []);
      domRegisteredData.dates.forEach(d => combined.add(d));
      locallyFilledDates.forEach(d => combined.add(d));
      map[diaryStorageKey] = Array.from(combined);
      chrome.storage.local.set({ iescolarConfirmedDatesByDiary_v2: map });
    });
  };

  const unmarkLocallyFilledDate = (dateStr: string) => {
    locallyFilledDates.delete(dateStr);
    domRegisteredData.dates.delete(dateStr);
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get(['iescolarConfirmedDatesByDiary_v2'], res => {
        const map: Record<string, string[]> = res.iescolarConfirmedDatesByDiary_v2 || {};
        map[diaryStorageKey] = (map[diaryStorageKey] || []).filter(d => d !== dateStr);
        chrome.storage.local.set({ iescolarConfirmedDatesByDiary_v2: map });
      });
    }
  };

  let currentSheet = matchResult.sheet;
  let isAmbiguous = matchResult.isAmbiguous;
  let requiresSelection = matchResult.requiresSelection;
  let userExplicitlySelectedSheet = false;

  const overlay = document.createElement('div');
  overlay.id = 'ps-iescolar-modal-overlay';
  overlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100vw;
    height: 100vh;
    background: rgba(0, 0, 0, 0.78);
    backdrop-filter: blur(6px);
    z-index: 99999999;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: system-ui, -apple-system, sans-serif;
  `;

  const renderModal = () => {
    const effectiveRequiresSelection = requiresSelection && !userExplicitlySelectedSheet;
    const registeredData = getMergedRegisteredData();
    const previewGroups = currentSheet
      ? buildIescolarPreview(currentSheet.lessons, diaryInfo, registeredData)
      : [];

    const pendingGroups = previewGroups.filter(g => g.status !== 'registrada');
    const doneGroups = previewGroups.filter(g => g.status === 'registrada');
    const visibleGroups = activeFilter === 'pending' ? pendingGroups : doneGroups;

    const readyCount = previewGroups.filter(g => g.status === 'pronta').length;
    const regCount = doneGroups.length;
    const confCount = previewGroups.filter(g => g.status === 'conferencia').length;
    const batchSelectableGroups = pendingGroups.filter(g => g.status === 'pronta' || g.status === 'conferencia');
    const selectedBatchGroups = batchSelectableGroups.filter(g => !batchExcludedDates.has(g.date));

    // Modo de execução em lote em andamento ou relatório final do lote
    if (batchProgressState) {
      const bp = batchProgressState;
      const pct = bp.total > 0 ? Math.round((bp.current / bp.total) * 100) : 0;
      overlay.innerHTML = `
        <div style="
          width: 560px;
          max-width: 94vw;
          max-height: 86vh;
          background: #09090b;
          border: 1px solid #27272a;
          border-radius: 14px;
          box-shadow: 0 20px 50px rgba(0,0,0,0.85), 0 0 24px rgba(52, 211, 153, 0.2);
          display: flex;
          flex-direction: column;
          overflow: hidden;
        ">
          <div style="padding: 14px 18px; background: #18181b; border-bottom: 1px solid #27272a; display: flex; justify-content: space-between; align-items: center;">
            <div>
              <h3 style="margin: 0; font-size: 14px; font-weight: 700; color: #f4f4f5;">
                ${bp.finished ? '🎉 Registro Automático Concluído' : '🚀 Salvando Aulas Automaticamente no iEscolar'}
              </h3>
              <span style="font-size: 11px; color: #38bdf8; font-weight: 600;">${diaryInfo.label}</span>
            </div>
            ${bp.finished ? `<button id="ps-iescolar-batch-back" style="background: transparent; border: none; color: #a1a1aa; font-size: 22px; cursor: pointer;">&times;</button>` : ''}
          </div>

          <div style="padding: 16px 18px; display: flex; flex-direction: column; gap: 12px; overflow-y: auto;">
            <div style="display: flex; justify-content: space-between; font-size: 12px; color: #e4e4e7;">
              <span>${bp.finished ? (stopBatchRequested ? '⏹️ Interrompido pelo professor' : '✅ Fila finalizada') : `⏳ Processando ${bp.currentDate}...`}</span>
              <strong>${bp.current} / ${bp.total} (${pct}%)</strong>
            </div>
            <div style="width: 100%; height: 8px; background: #27272a; border-radius: 999px; overflow: hidden;">
              <div style="width: ${pct}%; height: 100%; background: linear-gradient(90deg, #0284c7, #34d399); transition: width 0.25s ease;"></div>
            </div>

            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;">
              <div style="background: rgba(52, 211, 153, 0.12); border: 1px solid rgba(52, 211, 153, 0.3); border-radius: 6px; padding: 8px; text-align: center;">
                <span style="font-size: 10px; color: #a1a1aa; display: block;">✅ Salvas</span>
                <strong style="color: #34d399; font-size: 16px;">${bp.savedCount}</strong>
              </div>
              <div style="background: rgba(56, 189, 248, 0.12); border: 1px solid rgba(56, 189, 248, 0.3); border-radius: 6px; padding: 8px; text-align: center;">
                <span style="font-size: 10px; color: #a1a1aa; display: block;">⏭️ Já no Diário</span>
                <strong style="color: #38bdf8; font-size: 16px;">${bp.skippedCount}</strong>
              </div>
              <div style="background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.3); border-radius: 6px; padding: 8px; text-align: center;">
                <span style="font-size: 10px; color: #a1a1aa; display: block;">⚠️ Falhas</span>
                <strong style="color: #f87171; font-size: 16px;">${bp.failCount}</strong>
              </div>
            </div>

            <div style="max-height: 220px; overflow-y: auto; background: #141416; border: 1px solid #27272a; border-radius: 8px; padding: 8px; display: flex; flex-direction: column; gap: 4px;">
              ${bp.logs.length === 0
          ? `<span style="font-size: 11px; color: #71717a;">Iniciando preenchimento e salvamento da primeira aula...</span>`
          : bp.logs.slice().reverse().map(log => {
            const col = log.status === 'saved' ? '#34d399' : log.status === 'skipped' ? '#38bdf8' : '#f87171';
            const ico = log.status === 'saved' ? '✅' : log.status === 'skipped' ? '⏭️' : '⚠️';
            return `<div style="font-size: 11px; color: ${col}; padding: 4px 6px; border-bottom: 1px solid #1f1f23;">
                      <strong>${ico} ${log.date}:</strong> ${log.detail}
                    </div>`;
          }).join('')}
            </div>
          </div>

          <div style="padding: 12px 18px; background: #18181b; border-top: 1px solid #27272a; display: flex; justify-content: flex-end; gap: 8px;">
            ${!bp.finished ? `
              <button id="ps-iescolar-batch-stop" style="
                padding: 7px 14px;
                border-radius: 6px;
                background: #dc2626;
                color: #fff;
                border: none;
                font-size: 11px;
                font-weight: 700;
                cursor: pointer;
              ">
                ${stopBatchRequested ? '⏳ Parando após a aula atual...' : '⏹️ Parar Lote'}
              </button>
            ` : `
              <button id="ps-iescolar-batch-back-btn" style="
                padding: 7px 14px;
                border-radius: 6px;
                background: #0284c7;
                color: #fff;
                border: none;
                font-size: 11px;
                font-weight: 700;
                cursor: pointer;
              ">
                📋 Voltar ao Painel
              </button>
              <button id="ps-iescolar-batch-close-btn" style="
                padding: 7px 14px;
                border-radius: 6px;
                background: #27272a;
                color: #f4f4f5;
                border: 1px solid #3f3f46;
                font-size: 11px;
                font-weight: 600;
                cursor: pointer;
              ">
                Fechar
              </button>
            `}
          </div>
        </div>
      `;

      overlay.querySelector('#ps-iescolar-batch-stop')?.addEventListener('click', () => {
        stopBatchRequested = true;
        renderModal();
      });
      const backToList = () => {
        batchProgressState = null;
        isBatchRunning = false;
        stopBatchRequested = false;
        // Recarrega datas da tabela atualizada do DOM
        const fresh = detectIescolarRegisteredDates();
        fresh.dates.forEach(d => domRegisteredData.dates.add(d));
        renderModal();
      };
      overlay.querySelector('#ps-iescolar-batch-back')?.addEventListener('click', backToList);
      overlay.querySelector('#ps-iescolar-batch-back-btn')?.addEventListener('click', backToList);
      overlay.querySelector('#ps-iescolar-batch-close-btn')?.addEventListener('click', () => {
        overlay.remove();
        if (onClose) onClose();
      });
      return;
    }

    overlay.innerHTML = `
      <div style="
        width: 620px;
        max-width: 94vw;
        max-height: 88vh;
        background: #09090b;
        border: 1px solid #27272a;
        border-radius: 14px;
        box-shadow: 0 20px 50px rgba(0,0,0,0.8), 0 0 24px rgba(56, 189, 248, 0.2);
        display: flex;
        flex-direction: column;
        overflow: hidden;
      ">
        <!-- Header -->
        <div style="
          padding: 14px 18px;
          background: #18181b;
          border-bottom: 1px solid #27272a;
          display: flex;
          align-items: center;
          justify-content: space-between;
        ">
          <div style="display: flex; align-items: center; gap: 10px;">
            <div style="
              width: 32px;
              height: 32px;
              border-radius: 8px;
              background: rgba(56, 189, 248, 0.15);
              border: 1px solid rgba(56, 189, 248, 0.3);
              display: flex;
              align-items: center;
              justify-content: center;
              font-size: 16px;
            ">🎓</div>
            <div>
              <h3 style="margin: 0; font-size: 14px; font-weight: 700; color: #f4f4f5;">
                iEscolar Online — Registro de Aula (Marizópolis)
              </h3>
              <span style="font-size: 11px; color: #38bdf8; font-weight: 600;">
                ${diaryInfo.label}
              </span>
            </div>
          </div>
          <button id="ps-iescolar-btn-close" style="
            background: transparent;
            border: none;
            color: #a1a1aa;
            font-size: 22px;
            cursor: pointer;
            line-height: 1;
          ">&times;</button>
        </div>

        <!-- Body -->
        <div style="padding: 14px 18px; flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; background: #09090b;">
          
          <!-- Seletor de Aba da Planilha -->
          <div style="background: #141416; padding: 10px; border-radius: 8px; border: 1px solid ${effectiveRequiresSelection ? '#eab308' : '#27272a'};">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <span style="font-size: 11px; color: #a1a1aa; font-weight: 600;">
                📊 Aba da Planilha Vinculada:
              </span>
              <span style="font-size: 11px; color: ${effectiveRequiresSelection ? '#eab308' : '#34d399'}; font-weight: 700;">
                ${userExplicitlySelectedSheet && currentSheet
        ? `✅ ${currentSheet.sheetName} (${currentSheet.lessons.length} aulas)`
        : (!effectiveRequiresSelection && currentSheet
          ? `${currentSheet.sheetName} (${currentSheet.lessons.length} aulas)`
          : 'Aguardando seleção manual')}
              </span>
            </div>

            ${savedSheets.length > 1 ? `
              <select id="ps-iescolar-sheet-select" style="
                width: 100%;
                background: #09090b;
                color: #f4f4f5;
                border: 1px solid ${effectiveRequiresSelection ? '#eab308' : (isAmbiguous ? '#eab308' : '#3f3f46')};
                box-shadow: ${effectiveRequiresSelection ? '0 0 10px rgba(234, 179, 8, 0.3)' : 'none'};
                border-radius: 6px;
                padding: 7px 10px;
                font-size: 12px;
                outline: none;
                cursor: pointer;
              ">
                ${effectiveRequiresSelection ? `
                  <option value="" disabled selected>⚠️ Selecione a aba correspondente desta turma...</option>
                ` : ''}
                ${savedSheets.map(s => `
                  <option value="${s.sheetName}" ${!effectiveRequiresSelection && currentSheet && s.sheetName === currentSheet.sheetName ? 'selected' : ''}>
                    ${s.sheetName} (${s.lessons?.length || 0} aulas)
                  </option>
                `).join('')}
              </select>
            ` : ''}

            ${effectiveRequiresSelection ? `
              <div style="margin-top: 8px; padding: 8px 10px; background: rgba(234, 179, 8, 0.12); border: 1px solid rgba(234, 179, 8, 0.3); border-radius: 6px;">
                <div style="font-size: 11px; color: #fde047; font-weight: 700; display: flex; align-items: center; gap: 4px; margin-bottom: 2px;">
                  <span>⚠️</span>
                  <span>Seleção de Aba Obrigatória</span>
                </div>
                <div style="font-size: 10px; color: #fef08a; line-height: 1.35;">
                  ${matchResult.reason || 'Série/Ciclo não identificada com exatidão ou múltiplos ciclos compatíveis. Selecione a aba no campo acima para habilitar o preenchimento das aulas.'}
                </div>
              </div>
            ` : (isAmbiguous ? `
              <div style="margin-top: 6px; font-size: 10px; color: #fde047; display: flex; align-items: center; gap: 4px;">
                <span>⚠️</span>
                <span>Mais de uma aba compatível. Confira a aba desejada no seletor acima.</span>
              </div>
            ` : '')}
          </div>

          <!-- Resumo de Auditoria (clicável para alternar Pendentes vs Já no Diário) -->
          <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px;">
            <button type="button" id="ps-iescolar-tab-pending" style="
              background: ${activeFilter === 'pending' ? 'rgba(52, 211, 153, 0.18)' : 'rgba(52, 211, 153, 0.06)'};
              border: 1px solid ${activeFilter === 'pending' ? '#34d399' : 'rgba(52, 211, 153, 0.25)'};
              border-radius: 6px;
              padding: 6px 8px;
              text-align: center;
              cursor: pointer;
            ">
              <span style="font-size: 10px; color: #e4e4e7; display: block;">⏳ Pendentes</span>
              <strong style="color: #34d399; font-size: 15px;">${readyCount}</strong>
            </button>
            <button type="button" id="ps-iescolar-tab-done" style="
              background: ${activeFilter === 'done' ? 'rgba(56, 189, 248, 0.2)' : 'rgba(56, 189, 248, 0.06)'};
              border: 1px solid ${activeFilter === 'done' ? '#38bdf8' : 'rgba(56, 189, 248, 0.25)'};
              border-radius: 6px;
              padding: 6px 8px;
              text-align: center;
              cursor: pointer;
            ">
              <span style="font-size: 10px; color: #e4e4e7; display: block;">✅ Já no Diário / Feitas</span>
              <strong style="color: #38bdf8; font-size: 15px;">${regCount}</strong>
            </button>
            <button type="button" id="ps-iescolar-resync-portal" style="
              background: rgba(234, 179, 8, 0.1);
              border: 1px solid rgba(234, 179, 8, 0.35);
              border-radius: 6px;
              padding: 6px 8px;
              text-align: center;
              cursor: pointer;
            " title="Limpa a memória local e relê todos os meses do calendário do iEscolar (círculos azuis) para conferir exatamente o que foi salvo">
              <span style="font-size: 10px; color: #fde047; display: block; font-weight: 700;">🔄 Conferir Portal</span>
              <strong style="color: #fef08a; font-size: 11px;">Sincronizar Real</strong>
            </button>
          </div>

          <!-- Barra de Salvamento Automático em Lote (aba Pendentes) -->
          ${activeFilter === 'pending' && !effectiveRequiresSelection && batchSelectableGroups.length > 0 ? `
            <div style="
              background: linear-gradient(135deg, rgba(16, 185, 129, 0.12) 0%, rgba(2, 132, 199, 0.12) 100%);
              border: 1px solid rgba(52, 211, 153, 0.35);
              border-radius: 8px;
              padding: 10px 12px;
              display: flex;
              flex-direction: column;
              gap: 8px;
            ">
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                <div>
                  <strong style="font-size: 12px; color: #f4f4f5; display: block;">
                    🚀 Salvamento Automático em Lote
                  </strong>
                  <span style="font-size: 10px; color: #a1a1aa;">
                    Preenche e clica em <strong>Salvar</strong> no iEscolar para cada data marcada abaixo (com botão Parar)
                  </span>
                </div>
                <div style="display: flex; gap: 4px;">
                  <button type="button" id="ps-iescolar-select-all" style="font-size: 10px; padding: 3px 7px; border-radius: 4px; background: #27272a; border: 1px solid #3f3f46; color: #34d399; cursor: pointer;">Todas</button>
                  <button type="button" id="ps-iescolar-select-none" style="font-size: 10px; padding: 3px 7px; border-radius: 4px; background: #27272a; border: 1px solid #3f3f46; color: #a1a1aa; cursor: pointer;">Nenhuma</button>
                </div>
              </div>
              <button
                type="button"
                id="ps-iescolar-batch-start"
                ${selectedBatchGroups.length === 0 ? 'disabled' : ''}
                style="
                  width: 100%;
                  padding: 8px 12px;
                  border-radius: 6px;
                  background: ${selectedBatchGroups.length > 0 ? 'linear-gradient(135deg, #059669 0%, #0284c7 100%)' : '#27272a'};
                  color: ${selectedBatchGroups.length > 0 ? '#ffffff' : '#71717a'};
                  border: none;
                  font-size: 12px;
                  font-weight: 700;
                  cursor: ${selectedBatchGroups.length > 0 ? 'pointer' : 'not-allowed'};
                "
              >
                🚀 Preencher e Salvar ${selectedBatchGroups.length} Aula(s) Selecionada(s) Automaticamente
              </button>
            </div>
          ` : `
            <!-- Instruções de Fluxo -->
            <div style="background: rgba(56, 189, 248, 0.06); border: 1px solid rgba(56, 189, 248, 0.2); border-radius: 6px; padding: 8px 10px; font-size: 11px; color: #38bdf8; line-height: 1.4;">
              ${activeFilter === 'pending'
        ? '💡 <strong>Pendentes:</strong> Escolha uma data e clique em <strong>Preencher</strong> (manual) ou <strong>Salvar</strong> (automático).'
        : '✅ <strong>Já no Diário / Feitas:</strong> Aulas detectadas no diário ou já preenchidas. Se esqueceu de salvar alguma, clique em <strong>Refazer</strong>.'}
            </div>
          `}

          <!-- Lista de Datas Agrupadas -->
          <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 4px;">
            ${visibleGroups.length === 0 ? `
              <div style="text-align: center; padding: 30px 10px; color: #a1a1aa; font-size: 12px; background: #141416; border-radius: 8px; border: 1px solid #27272a;">
                ${activeFilter === 'pending'
          ? `<p style="color: #34d399; font-weight: 700;">🎉 Todas as aulas até a data de hoje já foram preenchidas/registradas!</p>
                     <span style="font-size: 10px; color: #71717a;">Datas futuras da planilha são preservadas para as próximas execuções.</span>`
          : `<p>Nenhuma aula registrada ou preenchida ainda neste diário.</p>`}
              </div>
            ` : visibleGroups.map((g, i) => {
            const isReady = g.status === 'pronta';
            const isReg = g.status === 'registrada';
            const isConf = g.status === 'conferencia';

            const badgeColor = isReady ? '#34d399' : isReg ? '#38bdf8' : isConf ? '#fde047' : '#ef4444';
            const badgeBg = isReady ? 'rgba(52, 211, 153, 0.15)' : isReg ? 'rgba(56, 189, 248, 0.15)' : isConf ? 'rgba(234, 179, 8, 0.15)' : 'rgba(239, 68, 68, 0.15)';
            const badgeLabel = isReady ? 'PRONTA' : isReg ? 'FEITA / NO DIÁRIO' : isConf ? 'CONFERÊNCIA' : 'INCOMPATÍVEL';

            return `
                <div style="
                  background: #141416;
                  border: 1px solid #27272a;
                  border-radius: 8px;
                  padding: 10px 12px;
                  display: flex;
                  flex-direction: column;
                  gap: 6px;
                ">
                  <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px;">
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                      ${(isReady || isConf) && !effectiveRequiresSelection ? `
                        <input
                          type="checkbox"
                          class="ps-iescolar-batch-chk"
                          data-date="${g.date}"
                          ${!batchExcludedDates.has(g.date) ? 'checked' : ''}
                          style="width: 14px; height: 14px; accent-color: #34d399; cursor: pointer;"
                          title="Incluir no salvamento automático em lote"
                        />
                      ` : ''}
                      <span style="
                        font-size: 10px;
                        font-weight: 700;
                        padding: 2px 6px;
                        border-radius: 4px;
                        background: ${badgeBg};
                        color: ${badgeColor};
                        border: 1px solid ${badgeColor};
                      ">${badgeLabel}</span>
                      <strong style="color: #f4f4f5; font-size: 12px;">📅 ${g.date}</strong>
                      <span style="
                        font-size: 10px;
                        padding: 1px 6px;
                        border-radius: 3px;
                        background: ${g.quantity > 1 ? 'rgba(168, 85, 247, 0.15)' : '#27272a'};
                        color: ${g.quantity > 1 ? '#c084fc' : '#a1a1aa'};
                        border: 1px solid ${g.quantity > 1 ? 'rgba(168, 85, 247, 0.4)' : '#3f3f46'};
                        font-weight: 600;
                      ">
                        ${g.quantity > 1 ? `⚡ ${g.quantity} Aulas (Geminadas)` : '1 Aula'}
                      </span>
                    </div>

                    ${effectiveRequiresSelection ? `
                      <button
                        type="button"
                        disabled
                        style="
                          padding: 5px 12px;
                          border-radius: 5px;
                          background: #27272a;
                          color: #71717a;
                          border: 1px solid #3f3f46;
                          font-size: 11px;
                          font-weight: 700;
                          cursor: not-allowed;
                          display: flex;
                          align-items: center;
                          gap: 4px;
                          opacity: 0.7;
                        "
                        title="Selecione explicitamente a aba da planilha no menu acima para habilitar o preenchimento"
                      >
                        🔒 Selecione a Aba Acima
                      </button>
                    ` : (isReady || isConf ? `
                      <div style="display: flex; gap: 6px; align-items: center;">
                        <button
                          type="button"
                          class="ps-iescolar-fill-btn"
                          data-idx="${i}"
                          style="
                            padding: 5px 10px;
                            border-radius: 5px;
                            background: #27272a;
                            color: #e4e4e7;
                            border: 1px solid #3f3f46;
                            font-size: 11px;
                            font-weight: 600;
                            cursor: pointer;
                          "
                          title="Apenas preencher os campos para revisão manual"
                        >
                          ⚡ Preencher
                        </button>
                        <button
                          type="button"
                          class="ps-iescolar-save-one-btn"
                          data-idx="${i}"
                          style="
                            padding: 5px 11px;
                            border-radius: 5px;
                            background: #34d399;
                            color: #09090b;
                            border: none;
                            font-size: 11px;
                            font-weight: 700;
                            cursor: pointer;
                          "
                          title="Preencher e clicar em Salvar automaticamente no iEscolar"
                        >
                          💾 Salvar
                        </button>
                      </div>
                    ` : isReg ? `
                      <div style="display: flex; gap: 6px; align-items: center;">
                        <button
                          type="button"
                          class="ps-iescolar-unmark-btn"
                          data-date="${g.date}"
                          style="
                            padding: 4px 8px;
                            border-radius: 5px;
                            background: transparent;
                            color: #a1a1aa;
                            border: 1px solid #3f3f46;
                            font-size: 10px;
                            cursor: pointer;
                          "
                          title="Mover de volta para a aba Pendentes"
                        >
                          ↩️ Pendente
                        </button>
                        <button
                          type="button"
                          class="ps-iescolar-fill-btn"
                          data-idx="${i}"
                          style="
                            padding: 4px 10px;
                            border-radius: 5px;
                            background: rgba(56, 189, 248, 0.15);
                            color: #38bdf8;
                            border: 1px solid rgba(56, 189, 248, 0.4);
                            font-size: 10px;
                            font-weight: 700;
                            cursor: pointer;
                          "
                        >
                          🔄 Refazer
                        </button>
                      </div>
                    ` : `
                      <span style="font-size: 10px; color: #71717a;">Não selecionável</span>
                    `)}
                  </div>

                  <!-- Conteúdo Previsto -->
                  <div style="font-size: 11px; color: #e4e4e7; line-height: 1.4; background: #09090b; padding: 6px 8px; border-radius: 4px;">
                    <strong style="color: #a1a1aa;">Conteúdo:</strong> ${g.combinedTopic.replace(/\n/g, ' • ')}
                  </div>

                  ${g.combinedMethodology ? `
                    <div style="font-size: 10px; color: #a1a1aa;">
                      <strong style="color: #71717a;">Metodologia:</strong> ${g.combinedMethodology}
                    </div>
                  ` : ''}

                  <!-- Motivo / Observações -->
                  <div style="font-size: 10px; color: ${isReady ? '#71717a' : badgeColor};">
                    ℹ️ ${g.statusReason}
                  </div>
                </div>
              `;
          }).join('')}
          </div>
        </div>

        <!-- Footer -->
        <div style="
          padding: 12px 18px;
          background: #18181b;
          border-top: 1px solid #27272a;
          display: flex;
          justify-content: space-between;
          align-items: center;
        ">
          <span style="font-size: 11px; color: #a1a1aa;">
            Marizópolis — iEscolar Online • Modo Revisão Ativo
          </span>
          <button id="ps-iescolar-btn-footer-close" style="
            padding: 6px 14px;
            border-radius: 6px;
            background: #27272a;
            color: #f4f4f5;
            border: 1px solid #3f3f46;
            font-size: 11px;
            font-weight: 600;
            cursor: pointer;
          ">
            Fechar Painel
          </button>
        </div>
      </div>
    `;

    // Handlers
    const closeHandler = () => {
      overlay.remove();
      if (onClose) onClose();
    };

    overlay.querySelector('#ps-iescolar-btn-close')?.addEventListener('click', closeHandler);
    overlay.querySelector('#ps-iescolar-btn-footer-close')?.addEventListener('click', closeHandler);

    overlay.querySelector('#ps-iescolar-tab-pending')?.addEventListener('click', () => {
      activeFilter = 'pending';
      renderModal();
    });
    overlay.querySelector('#ps-iescolar-tab-done')?.addEventListener('click', () => {
      activeFilter = 'done';
      renderModal();
    });

    // Conferência real: limpa o cache local deste diário e lê todos os meses do calendário do iEscolar (círculos azuis)
    overlay.querySelector('#ps-iescolar-resync-portal')?.addEventListener('click', async () => {
      const btn = overlay.querySelector<HTMLButtonElement>('#ps-iescolar-resync-portal');
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<span style="font-size: 10px; color: #fde047; display: block;">⏳ Lendo...</span><strong style="color: #fef08a; font-size: 11px;">Aguarde</strong>`;
      }

      // Oculta temporariamente o modal para não atrapalhar visualmente o scan do calendário
      overlay.style.display = 'none';
      const scanRes = await scanIescolarCalendarDates();
      overlay.style.display = 'flex';

      if (scanRes.success) {
        locallyFilledDates.clear();
        domRegisteredData.dates.clear();
        scanRes.registeredDates.forEach(item => {
          domRegisteredData.dates.add(item.date);
          locallyFilledDates.add(item.date);
        });
        // Sobrescreve o cache local deste diário com a verdade exata do portal
        const res = await storageGetAsync<Record<string, any>>([IESCOLAR_CONFIRMED_KEY]);
        const map: Record<string, string[]> = res[IESCOLAR_CONFIRMED_KEY] || {};
        map[diaryStorageKey] = Array.from(domRegisteredData.dates);
        await storageSetAsync({ [IESCOLAR_CONFIRMED_KEY]: map });

        activeFilter = 'pending';
        showIescolarToast(
          `✅ Conferência real concluída! ${scanRes.registeredDates.length} aula(s) realmente salva(s) no portal e ${scanRes.pendingDates.length} pendente(s).`,
          'success'
        );
      } else {
        showIescolarToast(`⚠️ ${scanRes.error || 'Não foi possível conferir o calendário.'}`, 'error');
      }

      renderModal();
    });

    // Seletor de abas
    const selectEl = overlay.querySelector<HTMLSelectElement>('#ps-iescolar-sheet-select');
    if (selectEl) {
      selectEl.addEventListener('change', () => {
        const found = savedSheets.find(s => s.sheetName === selectEl.value);
        if (found) {
          currentSheet = found;
          userExplicitlySelectedSheet = true;
          isAmbiguous = false;
          renderModal();
        }
      });
    }

    // Botão para mover de volta para Pendentes
    overlay.querySelectorAll('.ps-iescolar-unmark-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const dStr = btn.getAttribute('data-date');
        if (dStr) {
          unmarkLocallyFilledDate(dStr);
          renderModal();
        }
      });
    });

    // Checkboxes e controles do Lote
    overlay.querySelectorAll('.ps-iescolar-batch-chk').forEach(chk => {
      chk.addEventListener('change', () => {
        const dStr = chk.getAttribute('data-date');
        if (!dStr) return;
        if ((chk as HTMLInputElement).checked) {
          batchExcludedDates.delete(dStr);
        } else {
          batchExcludedDates.add(dStr);
        }
        renderModal();
      });
    });

    overlay.querySelector('#ps-iescolar-select-all')?.addEventListener('click', () => {
      batchExcludedDates.clear();
      renderModal();
    });

    overlay.querySelector('#ps-iescolar-select-none')?.addEventListener('click', () => {
      batchSelectableGroups.forEach(g => batchExcludedDates.add(g.date));
      renderModal();
    });

    // Iniciar Salvamento Automático em Lote (resiliente a recarregamento de página)
    overlay.querySelector('#ps-iescolar-batch-start')?.addEventListener('click', async () => {
      if (isBatchRunning || selectedBatchGroups.length === 0) return;
      const confirmed = window.confirm(
        `Deseja preencher e SALVAR automaticamente ${selectedBatchGroups.length} aula(s) no iEscolar (${diaryInfo.label})?\n\nMesmo que o iEscolar recarregue a página a cada aula, a extensão continuará automaticamente até concluir (você pode clicar em "Parar Lote" a qualquer momento).`
      );
      if (!confirmed) return;

      const newQueue: IescolarBatchQueueState = {
        active: true,
        diaryKey: diaryStorageKey,
        diary: diaryInfo,
        total: selectedBatchGroups.length,
        processedCount: 0,
        savedCount: 0,
        skippedCount: 0,
        failCount: 0,
        consecutiveFailures: 0,
        currentDateAttempts: 0,
        pendingGroups: selectedBatchGroups.map(g => ({ ...g })),
        logs: [],
        startedAt: Date.now(),
      };

      await storageSetAsync({ [IESCOLAR_BATCH_QUEUE_KEY]: newQueue });
      overlay.remove();
      runIescolarPersistentBatch(newQueue);
    });

    // Botão individual: Preencher e Salvar 1 aula automaticamente (resiliente a reload)
    overlay.querySelectorAll('.ps-iescolar-save-one-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const idx = parseInt(btn.getAttribute('data-idx') || '0', 10);
        const targetGroup = visibleGroups[idx];
        if (!targetGroup) return;

        const singleQueue: IescolarBatchQueueState = {
          active: true,
          diaryKey: diaryStorageKey,
          diary: diaryInfo,
          total: 1,
          processedCount: 0,
          savedCount: 0,
          skippedCount: 0,
          failCount: 0,
          consecutiveFailures: 0,
          currentDateAttempts: 0,
          pendingGroups: [{ ...targetGroup }],
          logs: [],
          startedAt: Date.now(),
        };

        await storageSetAsync({ [IESCOLAR_BATCH_QUEUE_KEY]: singleQueue });
        overlay.remove();
        runIescolarPersistentBatch(singleQueue);
      });
    });

    // Botões de Preenchimento Individual (somente preencher, modo revisão manual)
    overlay.querySelectorAll('.ps-iescolar-fill-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const idx = parseInt(btn.getAttribute('data-idx') || '0', 10);
        const targetGroup = visibleGroups[idx];
        if (!targetGroup) return;

        btn.setAttribute('disabled', 'true');
        btn.textContent = '⏳ Preenchendo...';

        const fillRes = await fillIescolarSingleDate(targetGroup, diaryInfo);

        if (fillRes.success) {
          locallyFilledDates.add(targetGroup.date);
          persistDiaryFilledDates();
          overlay.remove();
          showIescolarToast(fillRes.message, 'success');
          if (fillRes.unmappedWarnings && fillRes.unmappedWarnings.length > 0) {
            setTimeout(() => {
              showIescolarToast(`⚠️ Nota: ${fillRes.unmappedWarnings!.join(' ')}`, 'info');
            }, 1800);
          }
        } else {
          btn.removeAttribute('disabled');
          btn.textContent = '⚡ Preencher';
          showIescolarToast(`⚠️ ${fillRes.message}`, 'error');
        }
      });
    });
  };

  renderModal();
  document.body.appendChild(overlay);

  // Carrega histórico local de datas confirmadas deste diário (limpa chave v1 legada se existir)
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    chrome.storage.local.remove('iescolarFilledDatesByDiary');
    chrome.storage.local.get(['iescolarConfirmedDatesByDiary_v2'], res => {
      const saved: string[] = res.iescolarConfirmedDatesByDiary_v2?.[diaryStorageKey] || [];
      let changed = false;
      for (const d of saved) {
        if (!locallyFilledDates.has(d)) {
          locallyFilledDates.add(d);
          changed = true;
        }
      }
      if (domRegisteredData.dates.size > 0) {
        persistDiaryFilledDates();
      }
      if (changed) {
        renderModal();
      }
    });
  }
}

/**
 * Toast flutuante de feedback para o iEscolar
 */
export function showIescolarToast(message: string, type: 'success' | 'error' | 'info' = 'info') {
  const existing = document.getElementById('ps-iescolar-toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = 'ps-iescolar-toast';
  toast.textContent = message;
  toast.style.cssText = `
    position: fixed;
    top: 24px;
    right: 24px;
    z-index: 99999999;
    padding: 12px 20px;
    border-radius: 8px;
    background: ${type === 'success' ? '#059669' : type === 'error' ? '#dc2626' : '#0284c7'};
    color: #ffffff;
    font-family: system-ui, -apple-system, sans-serif;
    font-size: 13px;
    font-weight: 600;
    box-shadow: 0 10px 25px rgba(0,0,0,0.5);
    transition: opacity 0.3s ease;
    max-width: 420px;
    line-height: 1.4;
  `;

  document.body.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

/**
 * Injeta o widget flutuante persistente na tela do iEscolar
 */
export function injectIescolarFloatingWidget() {
  if (document.getElementById('ps-iescolar-widget')) return;

  const widgetBtn = document.createElement('div');
  widgetBtn.id = 'ps-iescolar-widget';
  widgetBtn.innerHTML = `
    <div style="display: flex; align-items: center; gap: 8px;">
      <span style="font-size: 15px;">🎓</span>
      <span>iEscolar Sync</span>
    </div>
  `;

  widgetBtn.style.cssText = `
    position: fixed;
    bottom: 24px;
    right: 24px;
    z-index: 999999;
    background: linear-gradient(135deg, #09090b 0%, #18181b 100%);
    color: #f4f4f5;
    padding: 10px 16px;
    border-radius: 30px;
    border: 1px solid rgba(56, 189, 248, 0.4);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4), 0 0 16px rgba(56, 189, 248, 0.2);
    cursor: pointer;
    font-family: system-ui, -apple-system, sans-serif;
    font-size: 13px;
    font-weight: 700;
    transition: all 0.25s ease;
    user-select: none;
  `;

  widgetBtn.addEventListener('mouseenter', () => {
    widgetBtn.style.transform = 'translateY(-2px) scale(1.03)';
    widgetBtn.style.borderColor = '#38bdf8';
  });

  widgetBtn.addEventListener('mouseleave', () => {
    widgetBtn.style.transform = 'translateY(0) scale(1)';
    widgetBtn.style.borderColor = 'rgba(56, 189, 248, 0.4)';
  });

  widgetBtn.addEventListener('click', () => {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get(['savedSheets', 'savedPlan'], res => {
        const sheets: ParsedWorkbookSheet[] = res.savedSheets || [];
        if (sheets.length > 0) {
          showIescolarPreviewModal(sheets);
        } else if (res.savedPlan && res.savedPlan.length > 0) {
          showIescolarPreviewModal([{ sheetName: 'Plano Geral', lessons: res.savedPlan }]);
        } else {
          showIescolarToast('⚠️ Nenhuma planilha encontrada. Abra a extensão no navegador para carregar o seu arquivo Excel.', 'info');
        }
      });
    }
  });

  document.body.appendChild(widgetBtn);
}

/**
 * Formata o rótulo legível do diário no padrão rigoroso:
 * "Ciclo III · Única · Noite · Linguagem Matemática"
 */
export function formatIescolarDiaryLabel(item: {
  serie?: string;
  turma?: string;
  turno?: string;
  disciplina?: string;
}): string {
  const formatWord = (s: string) => {
    if (!s) return '';
    const clean = s.trim();
    if (clean.toUpperCase() === 'UNICA') return 'Única';

    // Se for CICLO IV, Ciclo 4, etc.
    const mCiclo = clean.match(/^ciclo\s+(.+)$/i);
    if (mCiclo && mCiclo[1]) {
      return `Ciclo ${mCiclo[1].toUpperCase()}`;
    }

    // Title case padrão mantendo numerais romanos
    return clean
      .toLowerCase()
      .split(' ')
      .map(w => {
        const up = w.toUpperCase();
        if (['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'].includes(up)) {
          return up;
        }
        if (['de', 'da', 'do', 'das', 'dos', 'e'].includes(w)) {
          return w;
        }
        return w.charAt(0).toUpperCase() + w.slice(1);
      })
      .join(' ');
  };

  const serieFmt = formatWord(item.serie || '');
  const turmaFmt = formatWord(item.turma || '');
  const turnoFmt = formatWord(item.turno || '');
  const discFmt = formatWord(item.disciplina || '');

  const parts = [serieFmt, turmaFmt, turnoFmt, discFmt].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'Diário iEscolar';
}

/**
 * Identifica em qual tela do iEscolar o usuário se encontra
 */
export function detectIescolarScreen(options?: { pathname?: string; fullText?: string }): IescolarScreenType {
  const pathname = (options?.pathname || (typeof window !== 'undefined' ? window.location.pathname : '')).toLowerCase();
  const fullText = (options?.fullText || (typeof document !== 'undefined' ? document.body?.innerText || '' : '')).toLowerCase();

  if (pathname.includes('/login') || fullText.includes('informe seu usuário e senha') || (typeof document !== 'undefined' && document.querySelector('#formLogin, input[type="password"][id*="login"]'))) {
    return 'login';
  }

  if (pathname.includes('registroaula') || (fullText.includes('registro de aula') && !fullText.includes('gerenciar diários') && !fullText.includes('meus diários'))) {
    return 'registro_aula';
  }

  if (pathname.includes('frequencia') || (fullText.includes('lançamento de frequência') && !fullText.includes('gerenciar diários') && !fullText.includes('meus diários'))) {
    return 'frequencia';
  }

  if (
    pathname.includes('gerenciardiario') ||
    pathname.includes('meusdiarios') ||
    pathname.includes('diario') ||
    fullText.includes('gerenciar diários') ||
    fullText.includes('gerenciar diarios') ||
    fullText.includes('meus diários') ||
    fullText.includes('meus diarios')
  ) {
    return 'gerenciar_diarios';
  }

  return 'outro';
}

/**
 * Lê a lista de diários em "Gerenciar Diários → Meus diários" no iEscolar
 * Retorna as turmas identificadas ou a orientação caso o usuário esteja em outra tela.
 */
export function scrapeIescolarDiariesFromDOM(source?: {
  pathname?: string;
  html?: string;
  rootElement?: HTMLElement;
  isLoading?: boolean;
}): IescolarSyncResult {
  const pathname = source?.pathname || (typeof window !== 'undefined' ? window.location.pathname : '');
  const fullText = source?.html || (typeof document !== 'undefined' ? document.body?.innerText : '') || '';

  // 1. Identificar tela
  const screen = detectIescolarScreen({
    pathname,
    fullText,
  });

  if (screen === 'login') {
    return {
      status: 'unauthenticated',
      screen: 'login',
      message: 'Sua sessão no iEscolar expirou ou não está autenticada. Faça login no portal e tente novamente.',
    };
  }

  if (screen === 'registro_aula') {
    const currentDiary = detectIescolarDiaryInfo(fullText);
    return {
      status: 'wrong_screen',
      screen: 'registro_aula',
      message: 'Você está na tela de Registro de Aula.\n\nPara sincronizar a lista completa de diários da sua conta:\n1. Acesse no menu do iEscolar: Gerenciar Diários → Meus diários\n2. Abra a extensão e clique em "Sincronizar Meus Diários".',
      currentDiary,
    };
  }

  if (screen === 'frequencia') {
    return {
      status: 'wrong_screen',
      screen: 'frequencia',
      message: 'Você está na tela de Frequência.\n\nPara sincronizar seus diários, acesse: Gerenciar Diários → Meus diários.',
    };
  }

  // 2. Verificar se a tela está carregando (AJAX PrimeFaces)
  let isLoading = Boolean(source?.isLoading);
  if (!isLoading && typeof document !== 'undefined') {
    const loadingEl = document.querySelector('.ui-loading, #ajaxStatus[style*="display: block"], .ui-blockui:not([style*="display: none"]), .ui-dialog-visible[id*="loading"]');
    if (loadingEl) isLoading = true;
  }

  if (isLoading) {
    return {
      status: 'loading',
      screen: 'gerenciar_diarios',
      message: 'O iEscolar ainda está carregando a lista de diários. Aguarde um instante e tente novamente.',
    };
  }

  // 3. Extrair Diários da Tabela ou Painéis
  const diaries: IescolarDiaryItem[] = [];

  // Modo A: Inspeção do DOM vivo no navegador
  if (typeof document !== 'undefined' && !source?.html) {
    const root = source?.rootElement || document.body;
    const tables = Array.from(root.querySelectorAll<HTMLTableElement>('.ui-datatable table, .p-datatable table, table'));

    for (const table of tables) {
      if (table.classList.contains('ui-datepicker-calendar')) continue;

      const thead = table.querySelector('thead');
      const headerThs = thead ? Array.from(thead.querySelectorAll('th')) : [];
      const headerNames = headerThs.map(th => normalizeText(th.textContent || ''));

      const colCode = headerNames.findIndex(h => h.includes('cod') || h.includes('codigo') || h.includes('diario') || h === 'id');
      const colSerie = headerNames.findIndex(h => h.includes('serie') || h.includes('ciclo') || h.includes('etapa') || h.includes('ano'));
      const colTurma = headerNames.findIndex(h => h.includes('turma'));
      const colTurno = headerNames.findIndex(h => h.includes('turno') || h.includes('periodo'));
      const colDisc = headerNames.findIndex(h => h.includes('disciplina') || h.includes('componente') || h.includes('materia'));
      const colEscola = headerNames.findIndex(h => h.includes('escola') || h.includes('unidade'));

      const rows = Array.from(table.querySelectorAll('tbody tr'));
      for (const row of rows) {
        if (row.classList.contains('ui-datatable-empty-message')) continue;
        const rowText = row.textContent || '';
        if (rowText.toLowerCase().includes('nenhum registro') || rowText.toLowerCase().includes('nenhum diário')) continue;

        const cells = Array.from(row.querySelectorAll('td'));
        if (cells.length === 0) continue;

        let code = colCode !== -1 && cells[colCode] ? cells[colCode].textContent?.trim() : '';
        let serie = colSerie !== -1 && cells[colSerie] ? cells[colSerie].textContent?.trim() : '';
        let turma = colTurma !== -1 && cells[colTurma] ? cells[colTurma].textContent?.trim() : '';
        let turno = colTurno !== -1 && cells[colTurno] ? cells[colTurno].textContent?.trim() : '';
        let disciplina = colDisc !== -1 && cells[colDisc] ? cells[colDisc].textContent?.trim() : '';
        let escola = colEscola !== -1 && cells[colEscola] ? cells[colEscola].textContent?.trim() : '';

        // Fallbacks por texto da linha
        if (!serie) {
          const mSerie = rowText.match(/(?:Séries?|Series?|Ciclos?|Etapas?)\s*[:\-]?\s*([^•\n\r\t,]+)/i)
            || rowText.match(/\b(CICLO\s*(?:I{1,3}|IV|V|VI|VII|VIII|IX|X|\d+))\b/i)
            || rowText.match(/\b(\d+[ºª°]?\s*(?:Ano|Série))\b/i);
          if (mSerie) serie = (mSerie[1] || mSerie[0]).trim();
        }

        if (!turma) {
          const mTurma = rowText.match(/(?:Turmas?)\s*[:\-]?\s*([^•\n\r\t,]+)/i)
            || rowText.match(/\b(UNICA|ÚNICA|[A-D]|\d+[ºª°]?\s*[A-Z])\b/i);
          if (mTurma) turma = (mTurma[1] || mTurma[0]).trim();
        }

        if (!turno) {
          const mTurno = rowText.match(/(?:Turnos?)\s*[:\-]?\s*([^•\n\r\t,]+)/i)
            || rowText.match(/\b(Manhã|Matutino|Tarde|Vespertino|Noite|Noturno|Integral)\b/i);
          if (mTurno) turno = (mTurno[1] || mTurno[0]).trim();
        }

        if (!disciplina) {
          const mDisc = rowText.match(/(?:Disciplinas?|Componentes?\s*(?:Curriculares?)?)\s*[:\-]?\s*([^•\n\r\t,]+)/i);
          if (mDisc && mDisc[1]) {
            disciplina = mDisc[1].trim();
          } else {
            const common = ['Linguagem Matemática', 'Pensamento Computacional', 'Informática', 'Matemática', 'Língua Portuguesa', 'História', 'Geografia', 'Ciências', 'Artes', 'Educação Física', 'Inglês', 'Robótica'];
            for (const c of common) {
              if (normalizeText(rowText).includes(normalizeText(c))) {
                disciplina = c;
                break;
              }
            }
          }
        }

        if (!code) {
          const mCode = rowText.match(/(?:Cód(?:igo)?\.?|Diário\s*(?:n[º°])?|ID)\s*[:\-]?\s*([0-9A-Za-z\-]+)/i);
          if (mCode && mCode[1]) {
            code = mCode[1];
          } else {
            const firstCellText = (cells[0]?.textContent || '').trim();
            if (cells.length > 0 && /^\d+$/.test(firstCellText)) {
              code = firstCellText;
            }
          }
        }

        if (disciplina || serie) {
          const ciclo = extractRomanNumeral(serie) || extractRomanNumeral(turma) || undefined;
          const label = formatIescolarDiaryLabel({ serie, turma, turno, disciplina });
          const id = code || `${normalizeText(serie)}-${normalizeText(turma)}-${normalizeText(disciplina)}`;

          if (!diaries.some(d => d.id === id || d.label === label)) {
            diaries.push({
              id,
              code: code || undefined,
              serie: serie || 'Série Regular',
              ciclo,
              turma: turma || 'Única',
              turno: turno || 'Noite',
              disciplina: disciplina || 'Disciplina Regular',
              escola: escola || undefined,
              label,
            });
          }
        }
      }
    }

    // Se não encontrou por tabela, tenta cards / panels
    if (diaries.length === 0) {
      const cards = Array.from(root.querySelectorAll('.ui-panel, .ui-card, .ui-dataview-row'));
      for (const card of cards) {
        const text = card.textContent || '';
        if (text.length < 10) continue;
        const serie = (text.match(/\b(CICLO\s*(?:I{1,3}|IV|V|VI|VII|VIII|IX|X|\d+)|\d+[ºª°]?\s*Ano)\b/i) || [])[0] || '';
        const turma = (text.match(/\b(UNICA|ÚNICA|[A-D])\b/i) || [])[0] || 'Única';
        const turno = (text.match(/\b(Noite|Manhã|Tarde|Vespertino|Matutino|Noturno|Integral)\b/i) || [])[0] || 'Noite';
        const mDisc = text.match(/(?:Disciplinas?|Componentes?)\s*[:\-]?\s*([^•\n\r\t,]+)/i);
        let disciplina = mDisc && mDisc[1] ? mDisc[1].trim() : '';
        if (!disciplina) {
          const common = ['Linguagem Matemática', 'Pensamento Computacional', 'Informática', 'Matemática', 'Língua Portuguesa'];
          for (const c of common) {
            if (normalizeText(text).includes(normalizeText(c))) {
              disciplina = c;
              break;
            }
          }
        }
        const mCode = text.match(/(?:Cód(?:igo)?\.?|Diário|ID)\s*[:\-]?\s*([0-9A-Za-z\-]+)/i);
        const code = mCode ? mCode[1] : undefined;

        if (disciplina || serie) {
          const ciclo = extractRomanNumeral(serie) || undefined;
          const label = formatIescolarDiaryLabel({ serie, turma, turno, disciplina });
          const id = code || `${normalizeText(serie)}-${normalizeText(turma)}-${normalizeText(disciplina)}`;
          if (!diaries.some(d => d.id === id || d.label === label)) {
            diaries.push({
              id,
              code,
              serie: serie || 'Ciclo Indefinido',
              ciclo,
              turma,
              turno,
              disciplina: disciplina || 'Disciplina',
              label,
            });
          }
        }
      }
    }
  }

  // Modo B: Parser para source.html em testes unitários ou DOM isolado
  if (source?.html && diaries.length === 0) {
    const rawHtml = source.html;
    const rowMatches = rawHtml.match(/<tr[\s\S]*?<\/tr>/gi) || [];
    for (const rowHtml of rowMatches) {
      if (rowHtml.includes('<th') || rowHtml.includes('ui-datatable-empty-message') || rowHtml.toLowerCase().includes('nenhum registro')) continue;
      const strippedText = rowHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (strippedText.length < 5) continue;

      let code = '';
      let serie = '';
      let turma = '';
      let turno = '';
      let disciplina = '';

      // Tenta extrair diretamente das células <td> se houver 4 ou mais
      const tdList = Array.from(rowHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)).map(m => (m[1] ?? '').replace(/<[^>]+>/g, '').trim());
      if (tdList.length >= 5) {
        code = tdList[0] ?? '';
        serie = tdList[1] ?? '';
        turma = tdList[2] ?? '';
        turno = tdList[3] ?? '';
        disciplina = tdList[4] ?? '';
      } else if (tdList.length === 4) {
        serie = tdList[0] ?? '';
        turma = tdList[1] ?? '';
        turno = tdList[2] ?? '';
        disciplina = tdList[3] ?? '';
      } else {
        const mCode = strippedText.match(/(?:Cód(?:igo)?\.?|Diário|ID)\s*[:\-]?\s*([0-9A-Za-z\-]+)/i)
          || rowHtml.match(/<td>\s*(\d{2,10})\s*<\/td>/i);
        if (mCode && mCode[1]) code = mCode[1];

        const mSerie = strippedText.match(/\b(CICLO\s*(?:I{1,3}|IV|V|VI|VII|VIII|IX|X|\d+))\b/i)
          || strippedText.match(/(?:Séries?|Series?|Ciclos?|Etapas?)\s*[:\-]?\s*([^•\n\r\t,]+)/i);
        if (mSerie) serie = (mSerie[1] || mSerie[0]).trim();

        const mTurma = strippedText.match(/\b(UNICA|ÚNICA|[A-D])\b/i)
          || strippedText.match(/(?:Turmas?)\s*[:\-]?\s*([^•\n\r\t,]+)/i);
        if (mTurma) turma = (mTurma[1] || mTurma[0]).trim();

        const mTurno = strippedText.match(/\b(Noite|Manhã|Tarde|Vespertino|Matutino|Noturno|Integral)\b/i)
          || strippedText.match(/(?:Turnos?)\s*[:\-]?\s*([^•\n\r\t,]+)/i);
        if (mTurno) turno = (mTurno[1] || mTurno[0]).trim();

        const mDisc = strippedText.match(/(?:Disciplinas?|Componentes?)\s*[:\-]?\s*([^•\n\r\t,]+)/i);
        if (mDisc && mDisc[1]) {
          disciplina = mDisc[1].trim();
        } else {
          const common = ['Linguagem Matemática', 'Pensamento Computacional', 'Informática', 'Matemática', 'Língua Portuguesa'];
          for (const c of common) {
            if (normalizeText(strippedText).includes(normalizeText(c))) {
              disciplina = c;
              break;
            }
          }
        }
      }

      if (disciplina || serie) {
        const ciclo = extractRomanNumeral(serie) || extractRomanNumeral(turma) || undefined;
        const label = formatIescolarDiaryLabel({ serie, turma, turno, disciplina });
        const id = code || `${normalizeText(serie)}-${normalizeText(turma)}-${normalizeText(disciplina)}`;
        if (!diaries.some(d => d.id === id || d.label === label)) {
          diaries.push({
            id,
            code: code || undefined,
            serie: serie || 'Série Regular',
            ciclo,
            turma: turma || 'Única',
            turno: turno || 'Noite',
            disciplina: disciplina || 'Disciplina Regular',
            label,
          });
        }
      }
    }
  }

  if (diaries.length === 0) {
    const rawContent = (source?.html || (typeof document !== 'undefined' ? document.body?.innerText : '') || '').toLowerCase();
    const isEmptyTable = rawContent.includes('nenhum registro') || rawContent.includes('nenhum diário') || rawContent.includes('não há diários');
    return {
      status: 'empty',
      screen: 'gerenciar_diarios',
      diaries: [],
      message: isEmptyTable
        ? 'Nenhum diário encontrado atribuído ao seu usuário nesta unidade escolar.'
        : 'Nenhum diário foi identificado na página atual de Meus Diários.',
    };
  }

  return {
    status: 'success',
    screen: 'gerenciar_diarios',
    diaries,
    message: `${diaries.length} diário(s) encontrado(s) e sincronizado(s) com sucesso do iEscolar!`,
  };
}

/**
 * Gera um nome de aba Excel (<= 31 caracteres) ideal para casar automaticamente
 * com o diário do iEscolar (preservando o numeral romano do ciclo, ex: " - IV").
 */
export function getRecommendedIescolarSheetName(diary: IescolarDiaryInfo): string {
  const formatTitle = (s: string) =>
    s
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .map(w => {
        const up = w.toUpperCase();
        if (['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'].includes(up)) return up;
        if (['de', 'da', 'do', 'das', 'dos', 'e'].includes(w)) return w;
        return w.charAt(0).toUpperCase() + w.slice(1);
      })
      .join(' ');

  const disc = diary.disciplina ? formatTitle(diary.disciplina) : 'Diário';
  const rawSuffix = diary.ciclo
    ? diary.ciclo
    : diary.serie
      ? formatTitle(diary.serie)
      : '';

  const sanitizedDisc = disc.replace(/[\\/?*[\]:]/g, '').trim();
  const cleanSuffix = rawSuffix.replace(/[\\/?*[\]:]/g, '').trim();
  const sanitizedSuffix = cleanSuffix ? ` - ${cleanSuffix}` : '';

  const maxDiscLen = Math.max(8, 31 - sanitizedSuffix.length);
  const trimmedDisc = sanitizedDisc.length > maxDiscLen
    ? sanitizedDisc.slice(0, maxDiscLen).trim()
    : sanitizedDisc;

  return `${trimmedDisc}${sanitizedSuffix}`.slice(0, 31);
}

/**
 * Percorre os meses do calendário inline do diário aberto no iEscolar (Jan a Dez do ano letivo)
 * e extrai exatamente os dias habilitados (em negrito/clicáveis no sistema).
 */
export async function scanIescolarCalendarDates(): Promise<IescolarCalendarScanResult> {
  const diary = detectIescolarDiaryInfo();
  const recommendedSheetName = getRecommendedIescolarSheetName(diary);
  const marizopolisToday = getMarizopolisCurrentDate();
  const defaultYear = marizopolisToday.getFullYear();

  const emptyResult = (error: string): IescolarCalendarScanResult => ({
    success: false,
    diary,
    recommendedSheetName,
    year: defaultYear,
    dates: [],
    pendingDates: [],
    registeredDates: [],
    futureDates: [],
    error,
  });

  if (typeof document === 'undefined') {
    return emptyResult('Ambiente DOM indisponível.');
  }

  const form =
    document.querySelector<HTMLElement>('#formRegistroAula') ||
    document.querySelector<HTMLElement>('form[id*="RegistroAula"]') ||
    document.body;

  const getCalendar = () =>
    form.querySelector<HTMLElement>('.ui-datepicker-inline, .p-datepicker-inline, .ui-datepicker, .p-datepicker');

  const initialCal = getCalendar();
  if (!initialCal) {
    return emptyResult('Abra a tela de Registro de Aula de um diário no iEscolar para capturar as datas reais do calendário.');
  }

  const initialHeader = readCalendarHeaderMonthYear(initialCal);
  const targetYear = initialHeader?.year || defaultYear;

  // Coleta datas já registradas na tabela inferior (#dataTableRegistroAula — somente coluna "Data Aula")
  const tableRegisteredDates = collectRegisteredDatesFromDOMTables();

  // 1. Voltar até o primeiro mês disponível do ano letivo (Janeiro)
  showIescolarToast(`📅 Lendo calendário de ${diary.disciplina || 'diário'} (${targetYear})...`, 'info');
  for (let i = 0; i < 12; i++) {
    const cal = getCalendar();
    if (!cal) break;
    const cur = readCalendarHeaderMonthYear(cal);
    if (!cur || cur.year < targetYear || (cur.year === targetYear && cur.month === 0)) break;

    const prevBtn = cal.querySelector<HTMLElement>('.ui-datepicker-prev, .p-datepicker-prev, a[data-handler="prev"]');
    if (!prevBtn || prevBtn.classList.contains('ui-state-disabled') || prevBtn.classList.contains('p-disabled')) break;

    const beforeKey = `${cur.year}-${cur.month}`;
    prevBtn.click();
    await new Promise(r => setTimeout(r, 260));
    await waitForPrimeFacesAjaxIdle(1200);

    const afterCal = getCalendar();
    const after = afterCal ? readCalendarHeaderMonthYear(afterCal) : null;
    if (!after || `${after.year}-${after.month}` === beforeKey || after.year < targetYear) {
      // Se passou para o ano anterior, avança 1 mês de volta
      if (after && after.year < targetYear && afterCal) {
        const nextBtn = afterCal.querySelector<HTMLElement>('.ui-datepicker-next, .p-datepicker-next, a[data-handler="next"]');
        nextBtn?.click();
        await new Promise(r => setTimeout(r, 260));
      }
      break;
    }
  }

  // 2. Percorrer mês a mês até Dezembro coletando todos os dias habilitados
  const foundMap = new Map<string, IescolarScannedDate>();

  for (let step = 0; step < 12; step++) {
    const cal = getCalendar();
    if (!cal) break;
    const cur = readCalendarHeaderMonthYear(cal);
    if (!cur || cur.year > targetYear) break;

    if (cur.year === targetYear) {
      showIescolarToast(`📅 Lendo ${PT_MONTHS_LABEL[cur.month]}/${cur.year}...`, 'info');
      const cells = Array.from(
        cal.querySelectorAll<HTMLElement>('.ui-datepicker-calendar td, .p-datepicker-calendar td, table[class*="calendar"] td')
      );

      for (const cell of cells) {
        if (isCalendarDayCellDisabled(cell)) continue;
        const inner = cell.querySelector<HTMLElement>('a, span');
        const dayNum = parseInt((inner?.textContent || cell.textContent || '').trim(), 10);
        if (isNaN(dayNum) || dayNum < 1 || dayNum > 31) continue;

        const dd = String(dayNum).padStart(2, '0');
        const mm = String(cur.month + 1).padStart(2, '0');
        const dateStr = `${dd}/${mm}/${cur.year}`;
        const isoDate = `${cur.year}-${mm}-${dd}`;
        const dateObj = new Date(cur.year, cur.month, dayNum);
        const weekdayIndex = dateObj.getDay();
        const weekday = PT_WEEKDAYS[weekdayIndex] || '';
        const alreadyRegistered = isCalendarDayCellRegistered(cell, dateStr, tableRegisteredDates);
        const isFuture = dateObj > marizopolisToday;

        foundMap.set(isoDate, {
          date: dateStr,
          isoDate,
          weekday,
          weekdayIndex,
          lessonsCount: 1,
          alreadyRegistered,
          isFuture,
        });
      }
    }

    if (cur.year === targetYear && cur.month === 11) break;

    const nextBtn = cal.querySelector<HTMLElement>('.ui-datepicker-next, .p-datepicker-next, a[data-handler="next"]');
    if (!nextBtn || nextBtn.classList.contains('ui-state-disabled') || nextBtn.classList.contains('p-disabled')) break;

    const beforeKey = `${cur.year}-${cur.month}`;
    nextBtn.click();
    await new Promise(r => setTimeout(r, 280));
    await waitForPrimeFacesAjaxIdle(1200);

    const afterCal = getCalendar();
    const after = afterCal ? readCalendarHeaderMonthYear(afterCal) : null;
    if (!after || `${after.year}-${after.month}` === beforeKey || after.year > targetYear) break;
  }

  const dates = Array.from(foundMap.values()).sort((a, b) => a.isoDate.localeCompare(b.isoDate));

  // 2.5. Amostragem inteligente: escolhe preferencialmente 1 dia NÃO registrado do mês atualmente visível
  // (ou o mais recente) para cada dia da semana, clica nele e aguarda os chips de "* Aula(s):" atualizarem!
  const weekdayLessonsMap: Record<number, number> = {};
  const sampleByWeekday = new Map<number, IescolarScannedDate>();
  const currentCalAtEnd = getCalendar();
  const currentHeaderAtEnd = currentCalAtEnd ? readCalendarHeaderMonthYear(currentCalAtEnd) : null;

  // Ordena candidatos: 1º não registrados no mês atual, 2º não registrados mais recentes, 3º qualquer data
  const orderedForSampling = [...dates].sort((a, b) => {
    const aUnreg = a.alreadyRegistered ? 1 : 0;
    const bUnreg = b.alreadyRegistered ? 1 : 0;
    if (aUnreg !== bUnreg) return aUnreg - bUnreg;

    if (currentHeaderAtEnd) {
      const targetPrefix = `${currentHeaderAtEnd.year}-${String(currentHeaderAtEnd.month + 1).padStart(2, '0')}`;
      const aInCur = a.isoDate.startsWith(targetPrefix) ? 0 : 1;
      const bInCur = b.isoDate.startsWith(targetPrefix) ? 0 : 1;
      if (aInCur !== bInCur) return aInCur - bInCur;
    }

    // Mais recentes primeiro (próximos de Dezembro, onde terminou a varredura)
    return b.isoDate.localeCompare(a.isoDate);
  });

  for (const d of orderedForSampling) {
    const wIdx = d.weekdayIndex ?? -1;
    if (wIdx >= 0 && !sampleByWeekday.has(wIdx)) {
      sampleByWeekday.set(wIdx, d);
    }
  }

  const readCheckAulasSnapshot = (): { count: number; signature: string } => {
    // 1. Chips visíveis do p:selectCheckboxMenu multiple="true" (checkAulas ou checkDisciplinas)
    const tokenLabels = Array.from(
      document.querySelectorAll<HTMLElement>(
        '[id*="checkAulas"] .ui-selectcheckboxmenu-token-label, [id*="checkAulas"] .ui-selectcheckboxmenu-token, [id*="checkDisciplinas"] .ui-selectcheckboxmenu-token-label, [id*="checkDisciplinas"] .ui-selectcheckboxmenu-token'
      )
    );
    // Evita contar token + token-label duplicados se ambos existirem
    const uniqueTokens = Array.from(
      document.querySelectorAll<HTMLElement>(
        '[id*="checkAulas"] .ui-selectcheckboxmenu-token, [id*="checkDisciplinas"] .ui-selectcheckboxmenu-token'
      )
    );
    if (uniqueTokens.length > 0) {
      const sig = uniqueTokens.map(t => (t.textContent || '').trim()).join('|');
      return { count: uniqueTokens.length, signature: sig };
    }
    if (tokenLabels.length > 0) {
      const sig = tokenLabels.map(t => (t.textContent || '').trim()).join('|');
      return { count: tokenLabels.length, signature: sig };
    }

    // 2. Inputs internos de checkAulas/checkDisciplinas (busca no document inteiro pois o painel PrimeFaces pode estar no body)
    const inputs = Array.from(
      document.querySelectorAll<HTMLInputElement>('input[id*="checkAulas:"], input[id*="checkDisciplinas:"]')
    ).filter(inp => !inp.id.endsWith('_focus'));
    if (inputs.length > 0) {
      const sig = inputs
        .map(inp => {
          const lbl = findLabelForCheckbox(inp, document);
          return `${inp.id}:${(lbl?.textContent || '').trim()}`;
        })
        .join('|');
      return { count: inputs.length, signature: sig };
    }

    return { count: 1, signature: '' };
  };

  let capturedBnccOptions: string[] = [];
  let capturedMethodologyOptions: string[] = [];
  let capturedEditors: string[] = [];

  const captureFormMetadataSnapshot = async () => {
    try {
      const liveForm =
        document.querySelector<HTMLElement>('#formRegistroAula') ||
        document.querySelector<HTMLElement>('form[id*="RegistroAula"]') ||
        document.body;

      if (capturedBnccOptions.length === 0) {
        const bnccMatch = findSelectCheckboxMenuByLabel(
          ['HABILIDADES BNCC', 'HABILIDADE BNCC', 'BNCC', 'HABILIDADES'],
          liveForm,
          ['checkExperienceValues', 'bncc', 'habilidade']
        );
        if (bnccMatch.menu) {
          capturedBnccOptions = await readSelectCheckboxMenuOptions(bnccMatch.menu);
        } else {
          const inlineBncc = Array.from(
            document.querySelectorAll<HTMLInputElement>('input[id*="checkExperienceValues:"]')
          )
            .filter(inp => !inp.id.endsWith('_focus'))
            .map(inp => (findLabelForCheckbox(inp, document)?.textContent || '').replace(/\s+/g, ' ').trim())
            .filter(t => t && !isSelectPlaceholderLabel(normalizeText(t)));
          if (inlineBncc.length > 0) capturedBnccOptions = inlineBncc;
        }
      }

      if (capturedMethodologyOptions.length === 0) {
        const metMatch = findSelectCheckboxMenuByLabel(
          ['METODOLOGIAS', 'METODOLOGIA'],
          liveForm,
          ['metodologia', ':0:j_idt', 'j_idt147:0', 'j_idt151:0']
        );
        if (metMatch.menu) {
          capturedMethodologyOptions = await readSelectCheckboxMenuOptions(metMatch.menu);
        } else {
          const inlineMet = Array.from(
            document.querySelectorAll<HTMLInputElement>(
              '#formRegistroAula input[id*="j_idt147:0:"], #formRegistroAula input[type="checkbox"], input[id*="metodologia"][type="checkbox"]'
            )
          )
            .filter(inp => {
              const txt = (findLabelForCheckbox(inp, document)?.textContent || '').replace(/\s+/g, ' ').trim();
              return !isUnrelatedMethodologyCheckbox(inp, txt);
            })
            .map(inp => (findLabelForCheckbox(inp, document)?.textContent || '').replace(/\s+/g, ' ').trim());
          if (inlineMet.length > 0) capturedMethodologyOptions = inlineMet;
        }
      }

      if (capturedEditors.length === 0) {
        const editorChecks: Array<[string, string[]]> = [
          ['CONTEÚDO', ['CONTEÚDO', 'CONTEUDO', 'OBJETO DE CONHECIMENTO', 'OBJETOS DE CONHECIMENTO']],
          ['OUTRAS METODOLOGIAS', ['OUTRAS METODOLOGIAS', 'OUTRA METODOLOGIA']],
          ['RECURSOS DIDÁTICOS', ['RECURSOS DIDÁTICOS', 'RECURSOS DIDATICOS', 'RECURSOS']],
          ['ATIVIDADE', ['ATIVIDADE', 'ATIVIDADES', 'AVALIAÇÃO', 'AVALIACAO']],
          ['OBSERVAÇÕES', ['OBSERVAÇÕES', 'OBSERVACOES', 'OBSERVAÇÃO', 'OBSERVACAO']],
        ];
        const foundNames: string[] = [];
        for (const [labelName, aliases] of editorChecks) {
          const blk = findEditorBlockByLabel(aliases, liveForm);
          if (blk.textarea || blk.iframe) {
            foundNames.push(labelName);
          }
        }
        if (foundNames.length > 0) {
          capturedEditors = foundNames;
        }
      }
    } catch (err) {
      console.warn('[Professor Sync] Aviso ao ler metadados do formulário:', err);
    }
  };

  for (const [wIdx, sampleDate] of sampleByWeekday.entries()) {
    const liveForm =
      document.querySelector<HTMLElement>('#formRegistroAula') ||
      document.querySelector<HTMLElement>('form[id*="RegistroAula"]') ||
      document.body;
    const beforeSnap = readCheckAulasSnapshot();
    showIescolarToast(`🔎 Conferindo nº de aulas em ${sampleDate.weekday} (${sampleDate.date})...`, 'info');
    const clickRes = await selectIescolarCalendarDate(sampleDate.date, liveForm);
    if (clickRes.ok) {
      // Aguarda os chips de "* Aula(s):" atualizarem de fato após o clique na nova data
      const waitDeadline = Date.now() + 2600;
      let snap = readCheckAulasSnapshot();
      while (Date.now() < waitDeadline) {
        await waitForPrimeFacesAjaxIdle(1200);
        snap = readCheckAulasSnapshot();
        if (snap.signature && snap.signature !== beforeSnap.signature) {
          break;
        }
        await new Promise(r => setTimeout(r, 200));
      }
      weekdayLessonsMap[wIdx] = Math.max(1, snap.count);

      // Aproveita a data selecionada para ler BNCC, Metodologias e editores já renderizados pelo servidor
      if (capturedBnccOptions.length === 0 || capturedMethodologyOptions.length === 0) {
        await captureFormMetadataSnapshot();
      }
    }
  }

  for (const d of dates) {
    const wIdx = d.weekdayIndex ?? -1;
    if (wIdx >= 0 && weekdayLessonsMap[wIdx]) {
      d.lessonsCount = weekdayLessonsMap[wIdx];
    }
  }

  const shortWeekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const weekdayLessonsSummary = Object.entries(weekdayLessonsMap)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([w, cnt]) => `${shortWeekdays[Number(w)] || w}: ${cnt} ${cnt > 1 ? 'aulas' : 'aula'}`)
    .join(' · ');

  // 3. Tentar restaurar o calendário para o mês inicial do professor
  if (initialHeader) {
    for (let step = 0; step < 12; step++) {
      const cal = getCalendar();
      if (!cal) break;
      const cur = readCalendarHeaderMonthYear(cal);
      if (!cur || (cur.year === initialHeader.year && cur.month === initialHeader.month)) break;
      const curTotal = cur.year * 12 + cur.month;
      const initTotal = initialHeader.year * 12 + initialHeader.month;
      const btn = curTotal > initTotal
        ? cal.querySelector<HTMLElement>('.ui-datepicker-prev, .p-datepicker-prev, a[data-handler="prev"]')
        : cal.querySelector<HTMLElement>('.ui-datepicker-next, .p-datepicker-next, a[data-handler="next"]');
      if (!btn || btn.classList.contains('ui-state-disabled')) break;
      btn.click();
      await new Promise(r => setTimeout(r, 200));
    }
  }

  const registeredDates = dates.filter(d => d.alreadyRegistered);
  const futureDates = dates.filter(d => d.isFuture);
  const pendingDates = dates.filter(d => !d.alreadyRegistered && !d.isFuture);

  // 4. Garante leitura final de BNCC, Metodologias e editores presentes no formulário
  if (capturedBnccOptions.length === 0 || capturedMethodologyOptions.length === 0 || capturedEditors.length === 0) {
    await captureFormMetadataSnapshot();
  }

  const result: IescolarCalendarScanResult = {
    success: dates.length > 0,
    diary,
    recommendedSheetName,
    year: targetYear,
    dates,
    pendingDates,
    registeredDates,
    futureDates,
    weekdayLessonsMap,
    weekdayLessonsSummary: weekdayLessonsSummary || undefined,
    bnccOptions: capturedBnccOptions.length > 0 ? capturedBnccOptions : undefined,
    methodologyOptions: capturedMethodologyOptions.length > 0 ? capturedMethodologyOptions : undefined,
    detectedEditors: capturedEditors.length > 0 ? capturedEditors : undefined,
    error: dates.length === 0 ? 'Nenhuma data habilitada foi encontrada no calendário deste diário.' : undefined,
  };

  if (result.success) {
    const summaryNote = weekdayLessonsSummary ? ` (${weekdayLessonsSummary})` : '';
    showIescolarToast(
      `✅ ${dates.length} data(s) real(is) capturada(s) de ${diary.disciplina || 'diário'}${summaryNote}!`,
      'success'
    );
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.set({ lastIescolarCalendarScan: result });
    }
  } else {
    showIescolarToast(`⚠️ ${result.error}`, 'error');
  }

  return result;
}

const DEFAULT_IESCOLAR_METHODOLOGIES = [
  'Aula expositiva e/ou dialogada',
  'Atividades de fixação de aprendizagem',
  'Atividades de verificação de aprendizagem',
  'Oficinas sobre o conteúdo abordado na aula',
  'Debates, considerando a participação do aluno',
  'NOA - Novas Oportunidades de Aprendizagem (revisão)',
  'Elaboração de material concreto sobre a temática abordada',
  'Gincana e/ou Jogo lúdico e interativo',
  'Práticas laboratoriais (Robótica, Matemática ou Ciências)',
  'Pesquisa em laboratório ou dispositivos móveis',
  'Utilização de plataforma digital',
  'Utilização de recursos áudios visuais',
  'Seminários sobre temáticas em estudo',
  'Leitura de textos de gênero e temas diversos',
];

function formatPromptBnccSection(bnccOptions?: string[]): string {
  if (!bnccOptions || bnccOptions.length === 0) {
    return `\n- Catálogo de Habilidades BNCC no iEscolar: NENHUMA habilidade BNCC cadastrada neste diário no portal.\n  -> REGRA PARA ESTE DIÁRIO: NÃO invente códigos BNCC inexistentes. Deixe a coluna "Habilidades BNCC" VAZIA neste diário.`;
  }
  const compact = bnccOptions.length > 50;
  const formatted = bnccOptions
    .map(b => {
      const clean = b.replace(/\s+/g, ' ').trim();
      return `   - ${compact && clean.length > 155 ? `${clean.slice(0, 152)}...` : clean}`;
    })
    .join('\n');
  return `\n- Catálogo REAL de Habilidades BNCC deste diário no iEscolar (${bnccOptions.length} opções — USE EXCLUSIVAMENTE códigos/habilidades desta lista, NÃO invente códigos fora dela):\n${formatted}`;
}

function formatPromptMethodologySection(methodologyOptions?: string[]): string {
  if (methodologyOptions && methodologyOptions.length > 0) {
    return `\n- Opções REAIS de "METODOLOGIAS" deste diário no iEscolar (USE EXATAMENTE estes nomes na coluna "Metodologia", podendo combinar 1 ou 2 separados por ";"):\n${methodologyOptions.map(m => `   - ${m}`).join('\n')}`;
  }
  return `\n- Opções padrão de "METODOLOGIAS" no iEscolar:\n${DEFAULT_IESCOLAR_METHODOLOGIES.map(m => `   - ${m}`).join('\n')}`;
}

/**
 * Monta um prompt unificado para ChatGPT ou Gemini gerar UMA ÚNICA planilha (.xlsx ou tabelas)
 * contendo 1 ou múltiplos diários capturados, respeitando a quantidade exata de aulas de cada dia
 * (ex: 2 aulas na quarta, 3 aulas na quinta), além das listas reais de BNCC e Metodologias do portal.
 */
export function buildMultiDiaryIescolarAiPrompt(
  scans: IescolarCalendarScanResult[],
  options?: {
    targetAi?: 'chatgpt' | 'gemini';
    onlyPending?: boolean;
    overrideLessonsPerDay?: number; // opcional; quando omitido, usa a quantidade real detectada por dia!
  }
): string {
  const targetAi = options?.targetAi || 'chatgpt';
  const isMulti = scans.length > 1;
  const anyHasBncc = scans.some(s => s.bnccOptions && s.bnccOptions.length > 0);
  const allLackBncc = scans.every(s => !s.bnccOptions || s.bnccOptions.length === 0);

  const diarySections = scans.map((scan, sIdx) => {
    const listToUse = options?.onlyPending && scan.pendingDates.length > 0
      ? scan.pendingDates
      : scan.dates;

    let totalLessons = 0;
    const datesFormatted = listToUse
      .map((d, idx) => {
        const cnt = options?.overrideLessonsPerDay || d.lessonsCount || 1;
        totalLessons += cnt;
        return `${idx + 1}. ${d.date} (${d.weekday}) — ${cnt} ${cnt > 1 ? 'aulas' : 'aula'}`;
      })
      .join('\n');

    const bnccSection = formatPromptBnccSection(scan.bnccOptions);
    const metSection = formatPromptMethodologySection(scan.methodologyOptions);
    const editorsLine = scan.detectedEditors?.length
      ? `\n- Campos de texto detectados no formulário deste diário: ${scan.detectedEditors.join(', ')}`
      : '';

    return `=== DIÁRIO ${sIdx + 1}: ${scan.recommendedSheetName} ===
- Nome EXATO da aba no Excel: "${scan.recommendedSheetName}"
- Disciplina: ${scan.diary.disciplina || 'Informar disciplina'}
- Série / Ciclo: ${scan.diary.serie || 'Informar série/ciclo'}
- Turma: ${scan.diary.turma || 'Única'} | Turno: ${scan.diary.turno || 'Noite'} | Ano: ${scan.year}
${scan.weekdayLessonsSummary ? `- Carga semanal real detectada no iEscolar: ${scan.weekdayLessonsSummary}` : ''}
- Total: ${listToUse.length} dia(s) letivo(s) · ${totalLessons} linha(s)/aula(s) nesta aba${editorsLine}${bnccSection}${metSection}

Datas Reais e Quantidade Exata de Aulas por Dia (USE EXATAMENTE ESTAS DATAS E QUANTIDADES):
${datesFormatted}`;
  }).join('\n\n');

  const outputInstruction = targetAi === 'gemini'
    ? `Entrega (para importar na extensão Professor Sync):
1. Gere uma tabela separada para cada diário acima (com o nome exato da aba) para exportar ao Google Planilhas como .xlsx OU copiar e colar na extensão.
2. NÃO pule nenhuma data da lista e NÃO invente datas fora da lista.`
    : `Entrega (para importar na extensão Professor Sync):
1. Execute Python (openpyxl/pandas) para gerar UM ÚNICO arquivo Excel "${isMulti ? `Planejamento_iEscolar_${scans.length}_Diarios.xlsx` : `Planejamento_iEscolar_${(scans[0]?.recommendedSheetName || 'Diario').replace(/\s+/g, '_')}.xlsx`}" pronto para download.
2. Crie ${isMulti ? `uma aba separada para CADA diário acima` : `a aba`}, usando EXATAMENTE o nome informado em "Nome EXATO da aba no Excel" (a extensão vincula automaticamente cada aba ao diário aberto no iEscolar).
3. NÃO pule nenhuma data da lista e NÃO invente datas fora da lista.`;

  const bnccColumnInstruction = allLackBncc
    ? `6. "Habilidades BNCC": deixe VAZIA nos diários acima que não possuem catálogo BNCC cadastrado no iEscolar (não invente códigos inexistentes).`
    : anyHasBncc
      ? `6. "Habilidades BNCC": nos diários com catálogo BNCC listado acima, informe 1 ou 2 códigos EXATOS presentes na lista daquele diário (ex: EF06CO07 ou EF06MA01), coerentes com o tema da aula — NUNCA invente códigos fora da lista; nos diários marcados com "NENHUMA habilidade BNCC cadastrada", deixe a célula vazia.`
      : `6. "Habilidades BNCC": código(s) BNCC oficiais compatíveis quando aplicável (ou vazio se o diário não usar BNCC).`;

  return `Aja como um especialista pedagógico da Rede Municipal de Ensino de Marizópolis (PB).
Preciso do planejamento de aulas completo para o sistema **iEscolar Online**, usando **EXCLUSIVAMENTE** as datas reais, a quantidade exata de aulas por dia, as metodologias reais e o catálogo oficial de Habilidades BNCC extraídos de cada diário no portal.

${diarySections}

Regra Obrigatória de Quantidade de Aulas por Dia (Aulas Geminadas):
- Para cada data que indica **"1 aula"**: gere **1 linha** com aquela Data.
- Para cada data que indica **"2 aulas"** ou **"3 aulas"** (ex: 2 aulas na quarta, 3 aulas na quinta): gere **2 linhas** ou **3 linhas separadas** repetindo a **mesma Data (DD/MM/AAAA)**, numerando a coluna "Aula" sequencialmente (1, 2, 3, 4...), com conteúdos complementares para cada tempo daquele dia. A extensão agrupa automaticamente as linhas da mesma data na hora de salvar no iEscolar.

Estrutura Obrigatória de Cada Aba (7 colunas nesta ordem exata):
1. "Aula": numeração sequencial (1, 2, 3...)
2. "Data": exatamente no formato DD/MM/AAAA conforme a lista acima
3. "Conteúdo (Objeto de Conhecimento)": progressão pedagógica clara, realista e coerente com a disciplina e o ciclo, sem repetir textos idênticos
4. "Metodologia": utilize EXCLUSIVAMENTE combinações exatas das opções oficiais listadas no respectivo diário acima (separadas por ";" quando houver mais de uma), para que a extensão marque exatamente os checkboxes corretos no iEscolar
5. "Recursos Didáticos": materiais concretos usados em sala (ex: Quadro branco, marcador, atividade impressa, projetor, calculadora, etc.) — nunca deixe vazio
${bnccColumnInstruction}
7. "Observações": marcos como início de bimestre, revisão, atividade avaliativa ou acompanhamento da turma — nunca deixe vazio

${outputInstruction}`;
}

/**
 * Monta um prompt otimizado para ChatGPT e Gemini gerar a planilha (.xlsx ou tabela CSV)
 * usando EXCLUSIVAMENTE as datas reais extraídas do calendário do iEscolar Online.
 */
export function buildIescolarAiPrompt(
  scan: IescolarCalendarScanResult,
  options?: {
    lessonsPerDay?: number;
    targetAi?: 'chatgpt' | 'gemini';
    onlyPending?: boolean;
  }
): string {
  const perDay = Math.max(1, Math.min(4, options?.lessonsPerDay || 1));
  const targetAi = options?.targetAi || 'chatgpt';
  const listToUse = options?.onlyPending && scan.pendingDates.length > 0
    ? scan.pendingDates
    : scan.dates;

  const datesFormatted = listToUse
    .map((d, idx) => `${idx + 1}. ${d.date} (${d.weekday})`)
    .join('\n');

  const geminadaRule = perDay > 1
    ? `- Cada data da lista possui **${perDay} aulas geminadas**: gere **${perDay} linhas separadas** com a **mesma Data (DD/MM/AAAA)**, numerando a coluna "Aula" sequencialmente (1, 2, 3, 4...), com conteúdos complementares para cada tempo (Parte 1 e Parte 2).`
    : `- Cada data da lista possui **1 aula**: gere **1 linha por data**, numerando a coluna "Aula" sequencialmente (1, 2, 3...).`;

  const outputInstruction = targetAi === 'gemini'
    ? `Entrega (para importar na extensão Professor Sync):
1. Gere a tabela completa em formato estruturado (ou código CSV separado por ponto e vírgula ";") para que eu possa exportar para o Google Planilhas como .xlsx (com a aba nomeada exatamente "${scan.recommendedSheetName}") OU copiar e colar diretamente na extensão.
2. NÃO pule nenhuma data da lista e NÃO invente datas fora da lista.`
    : `Entrega (para importar na extensão Professor Sync):
1. Execute Python (openpyxl/pandas) para gerar o arquivo Excel "Planejamento_iEscolar_${scan.recommendedSheetName.replace(/\s+/g, '_')}.xlsx" pronto para download.
2. Nomeie a aba EXATAMENTE como: "${scan.recommendedSheetName}" (para vínculo automático com o diário no iEscolar).
3. NÃO pule nenhuma data da lista e NÃO invente datas fora da lista.`;

  const bnccSection = formatPromptBnccSection(scan.bnccOptions);
  const metSection = formatPromptMethodologySection(scan.methodologyOptions);
  const bnccRule = scan.bnccOptions && scan.bnccOptions.length > 0
    ? `6. "Habilidades BNCC": utilize EXCLUSIVAMENTE 1 ou 2 códigos exatos da lista real deste diário acima (NÃO invente códigos que não estejam na lista).`
    : `6. "Habilidades BNCC": deixe VAZIA, pois este diário não possui catálogo BNCC cadastrado no portal.`;

  return `Aja como um especialista pedagógico da Rede Municipal de Ensino de Marizópolis (PB).
Preciso do planejamento de aulas completo para o sistema **iEscolar Online**, usando **EXCLUSIVAMENTE** as datas reais, metodologias e catálogo BNCC extraídos do meu diário oficial no portal.

Dados do Diário:
- Disciplina: ${scan.diary.disciplina || 'Informar disciplina'}
- Série / Ciclo: ${scan.diary.serie || 'Informar série/ciclo'}
- Turma: ${scan.diary.turma || 'Única'}
- Turno: ${scan.diary.turno || 'Noite'}
- Ano Letivo: ${scan.year}
- Nome exato da aba no Excel: ${scan.recommendedSheetName}
- Total de datas reais do calendário: ${listToUse.length} dia(s) (${listToUse.length * perDay} aula(s) no total)${bnccSection}${metSection}

Datas Reais do Calendário Oficial do iEscolar (USE EXATAMENTE ESTAS DATAS):
${datesFormatted}

Regras de Estrutura Obrigatória (7 colunas nesta ordem exata):
1. "Aula": numeração sequencial (1, 2, 3...)
2. "Data": exatamente no formato DD/MM/AAAA conforme a lista acima
3. "Conteúdo (Objeto de Conhecimento)": progressão pedagógica clara, realista e coerente com a disciplina e o ciclo, sem repetir textos idênticos
4. "Metodologia": utilize EXCLUSIVAMENTE combinações exatas das opções oficiais listadas acima (separadas por ";" quando houver mais de uma)
5. "Recursos Didáticos": materiais usados em sala (ex: Quadro branco, marcador, atividade impressa, projetor, calculadora, etc.) — nunca deixe vazio
${bnccRule}
7. "Observações": marcos como início de bimestre, revisão, atividade avaliativa ou acompanhamento da turma — nunca deixe vazio

Regra de Quantidade de Aulas por Dia:
${geminadaRule}

${outputInstruction}`;
}

