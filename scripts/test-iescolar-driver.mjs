import assert from 'assert';
import {
  getMarizopolisCurrentDate,
  parseDateToMidnight,
  buildIescolarPreview,
  findMatchingSheetForIescolar,
  detectIescolarDiaryInfo,
  extractRomanNumeral,
  normalizeText,
  formatIescolarDiaryLabel,
  detectIescolarScreen,
  scrapeIescolarDiariesFromDOM,
  formatTopicForEditorHtml,
  findConteudoEditorElements,
  findEditorBlockByLabel,
  setEditorValueByElements,
  matchIescolarMethodologyLabels,
  selectIescolarMethodologyOptions,
  matchIescolarBnccOptions,
  findSelectCheckboxMenuByLabel,
  applySelectCheckboxMenuSelections,
  parseCalendarMonthYear,
  getRecommendedIescolarSheetName,
  buildIescolarAiPrompt,
  extractRegisteredDatesFromTableRows,
  findIescolarSaveButton,
  reconcileInFlightBatchDate,
  decideBatchRetryOutcome,
  isChromaticBackgroundColor,
  buildMultiDiaryIescolarAiPrompt,
  selectIescolarCheckAulas,
  isUnrelatedMethodologyCheckbox,
} from '../extension/utils/iescolar-driver.ts';

console.log('--- INICIANDO TESTES DO DRIVER IESCOLAR (DADOS FICTÍCIOS) ---');

// 1. Teste de Data de Marizópolis
const todayMarizopolis = getMarizopolisCurrentDate();
console.log(`[TEST 1] Data atual calculada para Marizópolis (UTC-3): ${todayMarizopolis.toLocaleDateString('pt-BR')}`);
assert(todayMarizopolis instanceof Date && !isNaN(todayMarizopolis.getTime()), 'Data de Marizópolis deve ser um Date válido');

// 2. Teste de Parser de Data
const d1 = parseDateToMidnight('10/02/2026');
assert.strictEqual(d1?.getDate(), 10);
assert.strictEqual(d1?.getMonth(), 1); // Fevereiro = 1
assert.strictEqual(d1?.getFullYear(), 2026);
console.log('✅ [TEST 2] Parser de datas DD/MM/AAAA e YYYY-MM-DD validado com sucesso.');

// 3. Teste de Filtro de Hoje e Datas Futuras + Duas Aulas na Mesma Data (Aulas Geminadas) + Data Já Registrada
const mockDiaryInfo = {
  escola: 'Escola Batista',
  turma: '6º Ano A',
  turno: 'Manhã',
  disciplina: 'Pensamento Computacional',
  label: 'Escola Batista • 6º Ano A • Pensamento Computacional',
};

// Gerar datas: uma passada, duas na mesma data passada (geminadas), uma futura
const pastDateStr = '10/02/2026';
const geminadaDateStr = '17/02/2026';
const futureDateStr = '20/12/2026'; // Claramente no futuro relativo a Nov 2026
const registeredDateStr = '24/02/2026'; // Aula já gravada no diário

const mockSheetLessons = [
  {
    number: 1,
    date: pastDateStr,
    topic: 'Introdução ao Pensamento Computacional',
    methodology: 'Aula expositiva dialogada',
  },
  // Geminadas na mesma data
  {
    number: 2,
    date: geminadaDateStr,
    topic: 'Algoritmos no cotidiano - Parte 1',
    methodology: 'Prática orientada',
  },
  {
    number: 3,
    date: geminadaDateStr,
    topic: 'Algoritmos no cotidiano - Parte 2: fluxogramas',
    methodology: 'Trabalho em duplas',
  },
  // Data já registrada no diário
  {
    number: 4,
    date: registeredDateStr,
    topic: 'Estruturas condicionais SE e SENÃO',
    methodology: 'Resolução de problemas',
  },
  // Data futura
  {
    number: 5,
    date: futureDateStr,
    topic: 'Apresentação final de projetos',
    methodology: 'Seminário',
  },
];

const mockRegisteredData = {
  dates: new Set([registeredDateStr]),
  uncertainDates: new Set(),
};

const preview = buildIescolarPreview(mockSheetLessons, mockDiaryInfo, mockRegisteredData);

console.log(`[TEST 3] Total de datas agrupadas na prévia: ${preview.length}`);

// 3.1 Conferir corte de datas futuras
const hasFuture = preview.some(g => g.date === futureDateStr);
assert.strictEqual(hasFuture, false, 'Datas futuras devem ser excluídas da prévia de preenchimento');
console.log('✅ [TEST 3.1] Datas futuras excluídas da prévia (mantidas na planilha para próximo ciclo).');

// 3.2 Conferir agrupamento de aulas geminadas
const geminadaGroup = preview.find(g => g.date === geminadaDateStr);
assert(geminadaGroup, 'Grupo da data geminada deve existir');
assert.strictEqual(geminadaGroup.quantity, 2, 'Quantidade deve ser 2 para aulas geminadas');
assert(geminadaGroup.combinedTopic.includes('Aula 2:') && geminadaGroup.combinedTopic.includes('Aula 3:'), 'Conteúdos devem ser unificados com identificação');
assert.strictEqual(geminadaGroup.status, 'pronta', 'Status deve ser pronta');
console.log(`✅ [TEST 3.2] Aulas geminadas agrupadas com quantidade 2 e conteúdos unificados: "${geminadaGroup.combinedTopic.replace(/\n/g, ' | ')}"`);

// 3.3 Conferir data já registrada
const registeredGroup = preview.find(g => g.date === registeredDateStr);
assert(registeredGroup, 'Grupo da data já registrada deve constar na prévia informativa');
assert.strictEqual(registeredGroup.status, 'registrada', 'Status deve ser "registrada"');
console.log(`✅ [TEST 3.3] Data já registrada classificada como "${registeredGroup.status}" (${registeredGroup.statusReason}).`);

// 4. Teste de Troca de Disciplina entre Semestres (Informática vs Pensamento Computacional)
const mockSheets = [
  {
    sheetName: 'Informática - 6º A',
    sheetTitle: 'Escola Batista • 6º Ano A • Manhã',
    lessons: [{ number: 1, date: '10/02/2026', topic: 'Informática Básica' }],
  },
  {
    sheetName: 'Pensamento Computacional - 6º A',
    sheetTitle: 'Escola Batista • 6º Ano A • Manhã',
    lessons: [{ number: 1, date: '04/08/2026', topic: 'Pensamento Computacional no 2º Semestre' }],
  },
  {
    sheetName: 'Matemática - 6º A',
    sheetTitle: 'Escola Batista • 6º Ano A',
    lessons: [{ number: 1, date: '11/02/2026', topic: 'Números Naturais' }],
  },
];

// Diário do 2º semestre abre "Pensamento Computacional"
const diarySemestre2 = {
  escola: 'Escola Batista',
  turma: '6º Ano A',
  turno: 'Manhã',
  disciplina: 'Pensamento Computacional',
  label: 'Escola Batista • 6º Ano A • Pensamento Computacional',
};

const matchSemestre2 = findMatchingSheetForIescolar(mockSheets, diarySemestre2);
assert.strictEqual(matchSemestre2.sheet?.sheetName, 'Pensamento Computacional - 6º A', 'Deve casar com a aba de Pensamento Computacional no 2º semestre');
console.log(`✅ [TEST 4.1] Troca semestral: diário "Pensamento Computacional" casou perfeitamente com a aba "${matchSemestre2.sheet?.sheetName}"`);

// Diário de disciplina anual abre "Matemática"
const diaryMatematica = {
  escola: 'Escola Batista',
  turma: '6º Ano A',
  turno: 'Manhã',
  disciplina: 'Matemática',
  label: 'Escola Batista • 6º Ano A • Matemática',
};

const matchMatematica = findMatchingSheetForIescolar(mockSheets, diaryMatematica);
assert.strictEqual(matchMatematica.sheet?.sheetName, 'Matemática - 6º A', 'Deve casar com a mesma aba de Matemática ao longo do ano');
console.log(`✅ [TEST 4.2] Disciplina anual: diário "Matemática" casou com a aba "${matchMatematica.sheet?.sheetName}"`);

// 5. Teste de Extração do Diário Real (Caso Relatado no iEscolar Online pelo Professor)
const sampleDomText = 'Série:CICLO IV, Turma:UNICA, Turno:NOITE, Disciplinas:LINGUAGEM MATEMÁTICA.';
const extractedDiary = detectIescolarDiaryInfo(sampleDomText);

console.log(`[TEST 5] Diário detectado: Série="${extractedDiary.serie}", Turma="${extractedDiary.turma}", Turno="${extractedDiary.turno}", Disciplina="${extractedDiary.disciplina}", Ciclo="${extractedDiary.ciclo}"`);
assert.strictEqual(extractedDiary.serie, 'CICLO IV', 'Série deve ser CICLO IV');
assert.strictEqual(extractedDiary.ciclo, 'IV', 'Ciclo romano extraído deve ser IV');
assert.strictEqual(extractedDiary.turma, 'UNICA', 'Turma deve ser UNICA');
assert.strictEqual(extractedDiary.turno, 'NOITE', 'Turno deve ser NOITE');
assert.strictEqual(extractedDiary.disciplina, 'LINGUAGEM MATEMÁTICA', 'Disciplina deve ser LINGUAGEM MATEMÁTICA completa');
assert(extractedDiary.label.includes('LINGUAGEM MATEMÁTICA'), 'Label deve conter LINGUAGEM MATEMÁTICA');
assert(extractedDiary.label.includes('CICLO IV'), 'Label deve conter CICLO IV');
console.log(`✅ [TEST 5] Extração do diário real validada com sucesso: "${extractedDiary.label}"`);

// 6. Testes Bidirecionais: Diário III <-> Aba III e Diário IV <-> Aba IV (Ordem Normal e Inversa)
const sheetCiclo3 = {
  sheetName: 'Linguagem Matemática - III',
  sheetTitle: '',
  lessons: Array.from({ length: 50 }, (_, i) => ({ number: i + 1, date: '10/02/2026', topic: `Aula ${i + 1} Ciclo III` })),
};

const sheetCiclo4 = {
  sheetName: 'Linguagem Matemática - IV',
  sheetTitle: '',
  lessons: Array.from({ length: 50 }, (_, i) => ({ number: i + 1, date: '10/02/2026', topic: `Aula ${i + 1} Ciclo IV` })),
};

const sheetsOrderNormal = [sheetCiclo3, sheetCiclo4]; // [III, IV]
const sheetsOrderReversed = [sheetCiclo4, sheetCiclo3]; // [IV, III]

const diaryCiclo3 = {
  serie: 'CICLO III',
  ciclo: 'III',
  turma: 'UNICA',
  turno: 'NOITE',
  disciplina: 'LINGUAGEM MATEMÁTICA',
  label: 'LINGUAGEM MATEMÁTICA • CICLO III • Turma Única • NOITE',
};

const diaryCiclo4 = {
  serie: 'CICLO IV',
  ciclo: 'IV',
  turma: 'UNICA',
  turno: 'NOITE',
  disciplina: 'LINGUAGEM MATEMÁTICA',
  label: 'LINGUAGEM MATEMÁTICA • CICLO IV • Turma Única • NOITE',
};

// 6.1: Diário IV com abas [III, IV]
const match4Normal = findMatchingSheetForIescolar(sheetsOrderNormal, diaryCiclo4);
assert.strictEqual(match4Normal.sheet?.sheetName, 'Linguagem Matemática - IV', 'Diário IV deve casar com Aba IV');
assert.strictEqual(match4Normal.requiresSelection, false, 'Diário IV não deve exigir seleção quando aba IV existe');
console.log(`✅ [TEST 6.1] Ordem [III, IV] + Diário IV -> Casou com "${match4Normal.sheet?.sheetName}" (Score: ${match4Normal.score})`);

// 6.2: Diário IV com abas [IV, III] (ordem inversa)
const match4Reversed = findMatchingSheetForIescolar(sheetsOrderReversed, diaryCiclo4);
assert.strictEqual(match4Reversed.sheet?.sheetName, 'Linguagem Matemática - IV', 'Diário IV deve casar com Aba IV na ordem inversa');
assert.strictEqual(match4Reversed.requiresSelection, false, 'Diário IV não deve exigir seleção na ordem inversa');
console.log(`✅ [TEST 6.2] Ordem [IV, III] + Diário IV -> Casou com "${match4Reversed.sheet?.sheetName}" (Score: ${match4Reversed.score})`);

// 6.3: Diário III com abas [III, IV]
const match3Normal = findMatchingSheetForIescolar(sheetsOrderNormal, diaryCiclo3);
assert.strictEqual(match3Normal.sheet?.sheetName, 'Linguagem Matemática - III', 'Diário III deve casar com Aba III');
assert.strictEqual(match3Normal.requiresSelection, false, 'Diário III não deve exigir seleção quando aba III existe');
console.log(`✅ [TEST 6.3] Ordem [III, IV] + Diário III -> Casou com "${match3Normal.sheet?.sheetName}" (Score: ${match3Normal.score})`);

// 6.4: Diário III com abas [IV, III] (ordem inversa)
const match3Reversed = findMatchingSheetForIescolar(sheetsOrderReversed, diaryCiclo3);
assert.strictEqual(match3Reversed.sheet?.sheetName, 'Linguagem Matemática - III', 'Diário III deve casar com Aba III na ordem inversa');
assert.strictEqual(match3Reversed.requiresSelection, false, 'Diário III não deve exigir seleção na ordem inversa');
console.log(`✅ [TEST 6.4] Ordem [IV, III] + Diário III -> Casou com "${match3Reversed.sheet?.sheetName}" (Score: ${match3Reversed.score})`);

// 7. Teste de Ausência de Série no Diário (Exige Seleção Obrigatória do Professor)
const diaryNoSerie = {
  serie: '',
  ciclo: undefined,
  turma: 'UNICA',
  turno: 'NOITE',
  disciplina: 'LINGUAGEM MATEMÁTICA',
  label: 'LINGUAGEM MATEMÁTICA • Turma Única • NOITE',
};

const matchNoSerie = findMatchingSheetForIescolar(sheetsOrderNormal, diaryNoSerie);
assert.strictEqual(matchNoSerie.requiresSelection, true, 'Sem Série identificada, deve exigir seleção obrigatória do professor');
assert.strictEqual(matchNoSerie.isAmbiguous, true, 'Sem Série identificada, deve sinalizar ambiguidade');
console.log(`✅ [TEST 7] Diário sem Série com abas [III, IV] -> requiresSelection=${matchNoSerie.requiresSelection} ("${matchNoSerie.reason}")`);

// 8. Teste de Formatação de Rótulos de Diários do iEscolar
const labelCiclo3 = formatIescolarDiaryLabel({
  serie: 'CICLO III',
  turma: 'UNICA',
  turno: 'NOITE',
  disciplina: 'LINGUAGEM MATEMÁTICA',
});
assert.strictEqual(labelCiclo3, 'Ciclo III · Única · Noite · Linguagem Matemática');
console.log(`✅ [TEST 8.1] Formatação do Ciclo III: "${labelCiclo3}"`);

const labelCiclo4 = formatIescolarDiaryLabel({
  serie: 'CICLO IV',
  turma: 'UNICA',
  turno: 'NOITE',
  disciplina: 'LINGUAGEM MATEMÁTICA',
});
assert.strictEqual(labelCiclo4, 'Ciclo IV · Única · Noite · Linguagem Matemática');
console.log(`✅ [TEST 8.2] Formatação do Ciclo IV: "${labelCiclo4}"`);

// 9. Teste de Sincronização em "Gerenciar Diários → Meus diários" (Entradas Distintas sem Planilha)
const sampleMeusDiariosHtml = `
  <div class="ui-panel-title">Gerenciar Diários - Meus diários</div>
  <div class="ui-datatable">
    <table>
      <thead>
        <tr>
          <th>Código</th>
          <th>Série / Ciclo</th>
          <th>Turma</th>
          <th>Turno</th>
          <th>Disciplina</th>
          <th>Ações</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>1042</td>
          <td>CICLO III</td>
          <td>UNICA</td>
          <td>NOITE</td>
          <td>LINGUAGEM MATEMÁTICA</td>
          <td><button>Registro de Aula</button></td>
        </tr>
        <tr>
          <td>1043</td>
          <td>CICLO IV</td>
          <td>UNICA</td>
          <td>NOITE</td>
          <td>LINGUAGEM MATEMÁTICA</td>
          <td><button>Registro de Aula</button></td>
        </tr>
      </tbody>
    </table>
  </div>
`;

const syncSuccess = scrapeIescolarDiariesFromDOM({
  pathname: '/professor/gerenciardiario.xhtml',
  html: sampleMeusDiariosHtml,
});

assert.strictEqual(syncSuccess.status, 'success', 'Status deve ser success');
assert.strictEqual(syncSuccess.screen, 'gerenciar_diarios', 'Tela deve ser gerenciar_diarios');
assert.strictEqual(syncSuccess.diaries?.length, 2, 'Devem ser extraídos 2 diários distintos');

const [d1Result, d2Result] = syncSuccess.diaries || [];
assert.strictEqual(d1Result.code, '1042', 'Código do diário 1 deve ser 1042');
assert.strictEqual(d1Result.serie, 'CICLO III', 'Série do diário 1 deve ser CICLO III');
assert.strictEqual(d1Result.ciclo, 'III', 'Ciclo romano do diário 1 deve ser III');
assert.strictEqual(d1Result.label, 'Ciclo III · Única · Noite · Linguagem Matemática');

assert.strictEqual(d2Result.code, '1043', 'Código do diário 2 deve ser 1043');
assert.strictEqual(d2Result.serie, 'CICLO IV', 'Série do diário 2 deve ser CICLO IV');
assert.strictEqual(d2Result.ciclo, 'IV', 'Ciclo romano do diário 2 deve ser IV');
assert.strictEqual(d2Result.label, 'Ciclo IV · Única · Noite · Linguagem Matemática');

assert.notStrictEqual(d1Result.id, d2Result.id, 'As duas turmas devem possuir identificadores distintos');
assert.notStrictEqual(d1Result.label, d2Result.label, 'As duas turmas devem possuir labels distintas');
console.log(`✅ [TEST 9] "Meus diários" sincronizou com sucesso 2 entradas distintas:\n   • ${d1Result.label} (Cód: ${d1Result.code})\n   • ${d2Result.label} (Cód: ${d2Result.code})`);

// 10. Teste de Tela Incorreta: Usuário em Registro de Aula (/professor/novo/registroaula.xhtml)
const sampleRegistroAulaHtml = `
  <h1>Registro de Aula</h1>
  <div class="ui-panel">Série:CICLO IV, Turma:UNICA, Turno:NOITE, Disciplinas:LINGUAGEM MATEMÁTICA.</div>
  <input class="hasDatepicker" value="25/11/2026" />
`;

const syncWrongScreen = scrapeIescolarDiariesFromDOM({
  pathname: '/professor/novo/registroaula.xhtml',
  html: sampleRegistroAulaHtml,
});

assert.strictEqual(syncWrongScreen.status, 'wrong_screen', 'Deve retornar wrong_screen');
assert.strictEqual(syncWrongScreen.screen, 'registro_aula', 'Tela identificada deve ser registro_aula');
assert(syncWrongScreen.message.includes('Gerenciar Diários → Meus diários'), 'Mensagem deve orientar abrir Gerenciar Diários');
assert(syncWrongScreen.currentDiary?.label.includes('LINGUAGEM MATEMÁTICA'), 'Deve identificar o diário atualmente aberto');
console.log(`✅ [TEST 10] Tela incorreta (Registro de Aula) tratada com orientação: "${syncWrongScreen.message.replace(/\n/g, ' ')}"`);

// 11. Teste de Estado de Carregamento (Loading AJAX)
const syncLoading = scrapeIescolarDiariesFromDOM({
  pathname: '/professor/gerenciardiario.xhtml',
  html: '<div>Gerenciar Diários</div>',
  isLoading: true,
});

assert.strictEqual(syncLoading.status, 'loading', 'Deve sinalizar status loading');
assert(syncLoading.message.includes('carregando'), 'Mensagem deve indicar carregamento');
console.log(`✅ [TEST 11] Estado de carregamento tratado: "${syncLoading.message}"`);

// 12. Teste de Lista Realmente Vazia
const sampleEmptyTableHtml = `
  <div>Gerenciar Diários - Meus diários</div>
  <table>
    <tbody>
      <tr class="ui-datatable-empty-message">
        <td>Nenhum registro encontrado.</td>
      </tr>
    </tbody>
  </table>
`;

const syncEmpty = scrapeIescolarDiariesFromDOM({
  pathname: '/professor/gerenciardiario.xhtml',
  html: sampleEmptyTableHtml,
});

assert.strictEqual(syncEmpty.status, 'empty', 'Deve identificar lista vazia');
assert.strictEqual(syncEmpty.diaries?.length, 0, 'Diários devem ser array vazio');
assert(syncEmpty.message.includes('Nenhum diário encontrado'), 'Mensagem deve indicar que a lista está vazia');
console.log(`✅ [TEST 12] Lista realmente vazia tratada: "${syncEmpty.message}"`);

// 13. Teste de Sessão Não Autenticada / Login
const syncLogin = scrapeIescolarDiariesFromDOM({
  pathname: '/login.xhtml',
  html: 'Informe seu usuário e senha para acessar o iEscolar',
});

assert.strictEqual(syncLogin.status, 'unauthenticated', 'Deve identificar sessão expirada');
console.log(`✅ [TEST 13] Sessão não autenticada tratada: "${syncLogin.message}"`);

// 14. Teste de Formatação de Conteúdo para CKEditor (Preservação de Quebras de Linha)
const singleLineHtml = formatTopicForEditorHtml('Expressões Algébricas e Equações do 1º Grau');
assert.strictEqual(singleLineHtml, '<p>Expressões Algébricas e Equações do 1º Grau</p>');
console.log(`✅ [TEST 14.1] Tópico linha única formatado: "${singleLineHtml}"`);

const multiLineHtml = formatTopicForEditorHtml('Aula 1: Conceito de variáveis\nAula 2: Resolução de equações');
assert.strictEqual(multiLineHtml, '<p>Aula 1: Conceito de variáveis</p><p>Aula 2: Resolução de equações</p>');
console.log(`✅ [TEST 14.2] Tópico com quebras de linha preservadas: "${multiLineHtml}"`);

// 15. Teste de Localização Exata do Editor CONTEÚDO entre 4 Editores no Formulário Real
function createMockNode(tagName, props = {}, children = []) {
  const node = {
    tagName: tagName.toUpperCase(),
    textContent: props.textContent || '',
    id: props.id || '',
    name: props.name || '',
    value: props.value || '',
    className: props.className || '',
    children: [],
    parentElement: null,
    style: {},
    contentDocument: props.isIframe ? { body: { innerHTML: '', textContent: '', dispatchEvent: () => {} } } : undefined,
    dispatchEvent: () => {},
    querySelectorAll(selector) {
      const results = [];
      const parts = selector.split(',').map(s => s.trim().toLowerCase());
      const traverse = (curr) => {
        for (const child of curr.children) {
          const tag = child.tagName.toLowerCase();
          const cls = child.className.toLowerCase();
          for (const p of parts) {
            if (p === tag) {
              results.push(child);
              break;
            } else if (p.startsWith('.') && cls.includes(p.slice(1))) {
              results.push(child);
              break;
            } else if (p.includes('.') && p.split('.')[0] === tag && cls.includes(p.split('.')[1])) {
              results.push(child);
              break;
            }
          }
          traverse(child);
        }
      };
      traverse(this);
      return results;
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    },
  };

  for (const c of children) {
    c.parentElement = node;
    node.children.push(c);
  }
  return node;
}

// Monta o formulário simulando os 4 editores reais observados no Ciclo IV
// Editor 0: Metodologia
const editor0Textarea = createMockNode('textarea', { id: 'formRegistroAula:j_idt147:0:j_idt151', value: '' });
const editor0Iframe = createMockNode('iframe', { className: 'cke_wysiwyg_frame', isIframe: true });
const editor0Block = createMockNode('div', {}, [
  createMockNode('label', { textContent: 'METODOLOGIA' }),
  editor0Textarea,
  createMockNode('div', { className: 'cke' }, [editor0Iframe]),
]);

// Editor 1: CONTEÚDO (ID real observado no iEscolar: formRegistroAula:j_idt147:1:j_idt151)
const editor1Textarea = createMockNode('textarea', { id: 'formRegistroAula:j_idt147:1:j_idt151', value: '' });
const editor1Iframe = createMockNode('iframe', { className: 'cke_wysiwyg_frame', isIframe: true });
const editor1Block = createMockNode('div', {}, [
  createMockNode('label', { textContent: 'CONTEÚDO' }),
  editor1Textarea,
  createMockNode('div', { className: 'cke' }, [editor1Iframe]),
]);

// Editor 2: Recursos Didáticos
const editor2Textarea = createMockNode('textarea', { id: 'formRegistroAula:j_idt147:2:j_idt151', value: '' });
const editor2Iframe = createMockNode('iframe', { className: 'cke_wysiwyg_frame', isIframe: true });
const editor2Block = createMockNode('div', {}, [
  createMockNode('label', { textContent: 'RECURSOS DIDÁTICOS' }),
  editor2Textarea,
  createMockNode('div', { className: 'cke' }, [editor2Iframe]),
]);

// Editor 3: Habilidades BNCC
const editor3Textarea = createMockNode('textarea', { id: 'formRegistroAula:j_idt147:3:j_idt151', value: '' });
const editor3Iframe = createMockNode('iframe', { className: 'cke_wysiwyg_frame', isIframe: true });
const editor3Block = createMockNode('div', {}, [
  createMockNode('label', { textContent: 'HABILIDADES BNCC' }),
  editor3Textarea,
  createMockNode('div', { className: 'cke' }, [editor3Iframe]),
]);

const mockFormRegistroAula = createMockNode('form', { id: 'formRegistroAula' }, [
  editor0Block,
  editor1Block,
  editor2Block,
  editor3Block,
]);

// Executa a localização específica de CONTEÚDO
const foundConteudo = findConteudoEditorElements(mockFormRegistroAula);

assert(foundConteudo.label !== null, 'Label de CONTEÚDO deve ser localizado');
assert.strictEqual(foundConteudo.label?.textContent, 'CONTEÚDO', 'Texto do label deve ser CONTEÚDO');
assert.strictEqual(foundConteudo.textareaId, 'formRegistroAula:j_idt147:1:j_idt151', 'Deve identificar o textarea específico de Conteúdo');
assert.strictEqual(foundConteudo.textarea?.id, 'formRegistroAula:j_idt147:1:j_idt151', 'Instância do textarea deve ser a do Conteúdo');
assert.strictEqual(foundConteudo.iframe, editor1Iframe, 'Iframe retornado deve ser o do editor de Conteúdo');

assert.notStrictEqual(foundConteudo.textareaId, 'formRegistroAula:j_idt147:0:j_idt151', 'Não deve selecionar o editor de Metodologia');
assert.notStrictEqual(foundConteudo.textareaId, 'formRegistroAula:j_idt147:2:j_idt151', 'Não deve selecionar o editor de Recursos');
assert.notStrictEqual(foundConteudo.textareaId, 'formRegistroAula:j_idt147:3:j_idt151', 'Não deve selecionar o editor de BNCC');
console.log(`✅ [TEST 15] Editor CONTEÚDO localizado com precisão entre 4 editores (ID: ${foundConteudo.textareaId})`);

// 16. Teste de Preenchimento Isolado: Altera CONTEÚDO e Preserva os Outros 3 Editores Intactos
const testTopicText = 'Aula 1: Propriedades da igualdade\nAula 2: Resolução de problemas';
setEditorValueByElements(foundConteudo, testTopicText);

// O editor de Conteúdo deve estar preenchido com HTML preservando quebras de linha
assert.strictEqual(
  editor1Textarea.value,
  '<p>Aula 1: Propriedades da igualdade</p><p>Aula 2: Resolução de problemas</p>',
  'Textarea de Conteúdo deve ter o HTML com quebras'
);
assert.strictEqual(
  editor1Iframe.contentDocument?.body?.innerHTML,
  '<p>Aula 1: Propriedades da igualdade</p><p>Aula 2: Resolução de problemas</p>',
  'Iframe visível do CKEditor deve ter o HTML com quebras'
);

// Os outros 3 editores devem permanecer COMPLETAMENTE VAZIOS / INTACTOS!
assert.strictEqual(editor0Textarea.value, '', 'Editor de Metodologia deve permanecer inalterado');
assert.strictEqual(editor0Iframe.contentDocument?.body?.innerHTML, '', 'Iframe de Metodologia deve permanecer inalterado');

assert.strictEqual(editor2Textarea.value, '', 'Editor de Recursos Didáticos deve permanecer inalterado');
assert.strictEqual(editor2Iframe.contentDocument?.body?.innerHTML, '', 'Iframe de Recursos Didáticos deve permanecer inalterado');

assert.strictEqual(editor3Textarea.value, '', 'Editor de BNCC deve permanecer inalterado');
assert.strictEqual(editor3Iframe.contentDocument?.body?.innerHTML, '', 'Iframe de BNCC deve permanecer inalterado');

console.log('✅ [TEST 16] Preenchimento isolado confirmado: Conteúdo atualizado e os demais 3 editores preservados intactos!');

// 17. Regressão: Label sem CKEditor próprio (ex: HABILIDADES BNCC em seção/select) NÃO pode capturar o CKEditor de CONTEÚDO
const singleConteudoTa = createMockNode('textarea', { id: 'formRegistroAula:j_idt99:0:editor', value: '' });
const singleConteudoIframe = createMockNode('iframe', { className: 'cke_wysiwyg_frame', isIframe: true });
const singleConteudoBlock = createMockNode('div', {}, [
  createMockNode('label', { textContent: 'CONTEÚDO' }),
  singleConteudoTa,
  createMockNode('div', { className: 'cke' }, [singleConteudoIframe]),
]);
const nonEditorBnccBlock = createMockNode('div', {}, [
  createMockNode('label', { textContent: 'HABILIDADES BNCC' }),
  createMockNode('div', {}, [createMockNode('span', { textContent: 'Selecione a habilidade' })]),
]);
const wrapperDiv = createMockNode('div', {}, [singleConteudoBlock, nonEditorBnccBlock]);
const formSingleEditor = createMockNode('form', { id: 'formRegistroAula' }, [wrapperDiv]);

const foundSingleConteudo = findConteudoEditorElements(formSingleEditor);
assert.strictEqual(foundSingleConteudo.textareaId, 'formRegistroAula:j_idt99:0:editor', 'Deve localizar o único editor de CONTEÚDO');

const wrongBnccLookup = findEditorBlockByLabel(['HABILIDADES BNCC', 'BNCC', 'HABILIDADES'], formSingleEditor);
assert.strictEqual(wrongBnccLookup.textarea, null, 'HABILIDADES BNCC sem CKEditor próprio NÃO pode capturar o textarea de CONTEÚDO');
assert.strictEqual(wrongBnccLookup.iframe, null, 'HABILIDADES BNCC sem CKEditor próprio NÃO pode capturar o iframe de CONTEÚDO');
console.log('✅ [TEST 17] Regressão protegida: campo BNCC sem editor próprio não captura nem sobrescreve o CKEditor de CONTEÚDO!');

// 18. Variações de rótulo de Conteúdo (ex: "OBJETOS DE CONHECIMENTO" no plural)
const pluralTa = createMockNode('textarea', { id: 'formRegistroAula:plural', value: '' });
const pluralIframe = createMockNode('iframe', { className: 'cke_wysiwyg_frame', isIframe: true });
const pluralForm = createMockNode('form', { id: 'formRegistroAula' }, [
  createMockNode('div', {}, [
    createMockNode('label', { textContent: 'OBJETOS DE CONHECIMENTO' }),
    pluralTa,
    createMockNode('div', { className: 'cke' }, [pluralIframe]),
  ]),
]);
const foundPlural = findConteudoEditorElements(pluralForm);
assert.strictEqual(foundPlural.textareaId, 'formRegistroAula:plural', 'Deve reconhecer label "OBJETOS DE CONHECIMENTO"');
console.log('✅ [TEST 18] Variação "OBJETOS DE CONHECIMENTO" localizada corretamente!');

// 19. Mapeamento de Metodologias para os 22 checkboxes reais do iEscolar Online
const realIescolarMetLabels = [
  'Apresentação Cultural sobre temática em estudo',
  'Atividades de fixação de aprendizagem',
  'Atividades de verificação de aprendizagem',
  'Aula de campo sobre conteúdos interdisciplinares',
  'Aula expositiva e/ou dialogada',
  'Debates, considerando a participação do aluno, suas críticas',
  'Elaboração de material concreto sobre a temática abordada',
  'Feira de Conhecimentos (Ciências, Cultura, Linguagens)',
  'Gincana e/ou Jogo lúdico e interativo',
  'Júri simulado e/ou esquete e/ou teatro sobre temáticas em estudo',
  'Leitura de textos de gênero e temas diversos em sala ou na biblioteca',
  'NOA - Novas Oportunidades de Aprendizagem (revisão)',
  'Oficinas sobre o conteúdo abordado na aula',
  'Palestra e/ou mesa redonda e/ou entrevista',
  'Pesquisa em laboratório ou dispositivos móveis utilizando de',
  'Projeto de pesquisa- tema gerador',
  'Práticas esportivas envolvendo temática de estudo',
  'Práticas laboratoriais- (Robótica, Matemática ou Ciências)',
  'Sarau Literário',
  'Seminários sobre temáticas em estudo',
  'Utilização de plataforma digital',
  'Utilização de recursos áudios visuais (Documentos, Música. D',
];

const metMatch1 = matchIescolarMethodologyLabels('Aula expositiva dialogada e sondagem diagnóstica oral', realIescolarMetLabels);
assert(metMatch1.includes('Aula expositiva e/ou dialogada'), 'Deve marcar Aula expositiva e/ou dialogada');
assert(metMatch1.includes('Atividades de verificação de aprendizagem'), 'Deve marcar Atividades de verificação de aprendizagem');

const metMatch2 = matchIescolarMethodologyLabels('Oficina prática de construção de sequências lógicas e exercícios de fixação', realIescolarMetLabels);
assert(metMatch2.includes('Oficinas sobre o conteúdo abordado na aula'), 'Deve marcar Oficinas');
assert(metMatch2.includes('Atividades de fixação de aprendizagem'), 'Deve marcar Atividades de fixação');
console.log(`✅ [TEST 19] Mapeamento de metodologias reais validado (${metMatch1.length} + ${metMatch2.length} opções casadas)!`);

// 20. Parser de cabeçalho colado do calendário PrimeFaces ("Março2026")
const parsedHeader = parseCalendarMonthYear('Março2026');
assert.deepStrictEqual(parsedHeader, { month: 2, year: 2026 }, 'Deve extrair Março (2) e 2026 de "Março2026"');
const parsedHeaderSelect = parseCalendarMonthYear('', '11', '2026');
assert.deepStrictEqual(parsedHeaderSelect, { month: 11, year: 2026 }, 'Deve extrair Dezembro (11) de valor numérico de <select>');
console.log('✅ [TEST 20] Parser de cabeçalho "Março2026" e <select> do calendário validado!');

// 21. Nome recomendado de aba Excel (<= 31 caracteres, preservando ciclo romano)
const recSheetPc = getRecommendedIescolarSheetName({
  serie: 'CICLO IV',
  ciclo: 'IV',
  turma: 'UNICA',
  turno: 'NOITE',
  disciplina: 'PENSAMENTO COMPUTACIONAL',
  label: 'PENSAMENTO COMPUTACIONAL • CICLO IV',
});
assert(recSheetPc.length <= 31, 'Nome da aba Excel deve ter no máximo 31 caracteres');
assert(recSheetPc.endsWith(' - IV'), `Nome da aba deve preservar o ciclo romano (" - IV"), obtido: "${recSheetPc}"`);
console.log(`✅ [TEST 21] Nome recomendado de aba Excel: "${recSheetPc}" (${recSheetPc.length} chars)`);

// 22. Geração de Prompt para ChatGPT e Gemini usando datas reais do calendário
const mockScan = {
  success: true,
  diary: {
    serie: 'CICLO IV',
    ciclo: 'IV',
    turma: 'UNICA',
    turno: 'NOITE',
    disciplina: 'PENSAMENTO COMPUTACIONAL',
    label: 'PENSAMENTO COMPUTACIONAL • CICLO IV • Turma Única • NOITE',
  },
  recommendedSheetName: recSheetPc,
  year: 2026,
  dates: [
    { date: '10/03/2026', isoDate: '2026-03-10', weekday: 'Terça-feira', alreadyRegistered: false, isFuture: false },
    { date: '17/03/2026', isoDate: '2026-03-17', weekday: 'Terça-feira', alreadyRegistered: false, isFuture: false },
    { date: '24/03/2026', isoDate: '2026-03-24', weekday: 'Terça-feira', alreadyRegistered: false, isFuture: false },
    { date: '31/03/2026', isoDate: '2026-03-31', weekday: 'Terça-feira', alreadyRegistered: false, isFuture: false },
  ],
  pendingDates: [
    { date: '10/03/2026', isoDate: '2026-03-10', weekday: 'Terça-feira', alreadyRegistered: false, isFuture: false },
    { date: '17/03/2026', isoDate: '2026-03-17', weekday: 'Terça-feira', alreadyRegistered: false, isFuture: false },
  ],
  registeredDates: [],
  futureDates: [],
};

const promptGpt = buildIescolarAiPrompt(mockScan, { lessonsPerDay: 2, targetAi: 'chatgpt' });
assert(promptGpt.includes('10/03/2026 (Terça-feira)'), 'Prompt ChatGPT deve listar as datas reais');
assert(promptGpt.includes('2 aulas geminadas'), 'Prompt ChatGPT deve instruir sobre aulas geminadas');
assert(promptGpt.includes('Python'), 'Prompt ChatGPT deve pedir geração de .xlsx via Python');

const promptGemini = buildIescolarAiPrompt(mockScan, { lessonsPerDay: 1, targetAi: 'gemini', onlyPending: true });
assert(promptGemini.includes('10/03/2026 (Terça-feira)'), 'Prompt Gemini deve incluir datas pendentes');
assert(!promptGemini.includes('31/03/2026'), 'Prompt Gemini com onlyPending deve omitir datas fora de pendingDates');
assert(promptGemini.includes('Google Planilhas'), 'Prompt Gemini deve instruir exportação/cópia compatível com Gemini');
console.log('✅ [TEST 22] Prompts ChatGPT e Gemini com datas reais do calendário validados!');

// 23. Extração exata da coluna "Data Aula" em #dataTableRegistroAula (sem confundir com "Data Registro")
const extractedFromRealTable = extractRegisteredDatesFromTableRows(
  ['Data Registro', 'Data Aula', 'Aula', 'Professor', 'Ações'],
  [
    ['08/12/2026 16:00', '17/03/2026', 'Turno: NOITE Aula 5 - PENSAMENTO COMPUTACIONAL', 'PROFESSOR TESTE', ''],
    ['08/12/2026 16:00', '10/03/2026', 'Turno: NOITE Aula 5 - PENSAMENTO COMPUTACIONAL', 'PROFESSOR TESTE', ''],
  ]
);
assert(extractedFromRealTable.has('10/03/2026'), 'Deve detectar 10/03/2026 da coluna Data Aula');
assert(extractedFromRealTable.has('17/03/2026'), 'Deve detectar 17/03/2026 da coluna Data Aula');
assert(!extractedFromRealTable.has('08/12/2026'), 'NÃO deve confundir Data Registro (08/12/2026 16:00) com Data Aula');
console.log('✅ [TEST 23] Tabela #dataTableRegistroAula lê apenas Data Aula (10/03 e 17/03) ignorando Data Registro (08/12)!');

// 24. Localização exata do botão Salvar oficial (formRegistroAula:j_idt157 .button-geral-verde)
const realSaveLink = createMockNode('a', {
  id: 'formRegistroAula:j_idt157',
  className: 'ui-commandlink ui-widget button-geral-verde',
  textContent: 'Salvar',
});
const mockSaveForm = createMockNode('form', { id: 'formRegistroAula' }, [
  createMockNode('a', { id: 'formRegistroAula:j_idt132', className: 'ui-commandlink ui-widget ui-button-success', textContent: 'NÃO' }),
  createMockNode('a', { id: 'formRegistroAula:j_idt133', className: 'ui-commandlink ui-widget ui-button-success', textContent: 'SIM' }),
  createMockNode('a', { id: 'cke_27', className: 'cke_button cke_button__bold', textContent: 'Negrito' }),
  realSaveLink,
]);
const foundSaveBtn = findIescolarSaveButton(mockSaveForm);
assert.strictEqual(foundSaveBtn, realSaveLink, 'Deve localizar exatamente o botão verde Salvar (formRegistroAula:j_idt157)');
console.log(`✅ [TEST 24] Botão oficial Salvar localizado com precisão (ID: ${foundSaveBtn?.id})!`);

// 25. Reconciliação de aula "em voo" após recarregamento completo da página pelo iEscolar
const mockQueue = {
  active: true,
  diaryKey: 'pensamento-computacional-ciclo-iv',
  diary: { label: 'PENSAMENTO COMPUTACIONAL • CICLO IV' },
  total: 3,
  processedCount: 1,
  savedCount: 0,
  skippedCount: 0,
  failCount: 0,
  consecutiveFailures: 0,
  pendingGroups: [],
  inFlightDate: '10/03/2026',
  logs: [],
  startedAt: Date.now(),
};
const recOk = reconcileInFlightBatchDate(mockQueue, new Set(['10/03/2026']), { hasError: false, hasSuccess: false, messages: [] });
assert.strictEqual(recOk.status, 'saved', 'Deve confirmar salvamento quando a data aparece na tabela após reload');
assert.strictEqual(recOk.confirmedDate, '10/03/2026');

const recErr = reconcileInFlightBatchDate(mockQueue, new Set(), { hasError: true, hasSuccess: false, messages: ['Campo obrigatório'] });
assert.strictEqual(recErr.status, 'error', 'Deve sinalizar erro se o Growl retornar mensagem de erro após reload');
console.log('✅ [TEST 25] Reconciliação de lote resiliente a recarregamento de página validada!');

// 26. Política de reenvio automático: até 3 tentativas antes de pular para a próxima aula
const retry1 = decideBatchRetryOutcome(0); // 1ª tentativa falhou -> tenta 2ª
assert.strictEqual(retry1.shouldRetry, true);
assert.strictEqual(retry1.nextAttempt, 1);

const retry2 = decideBatchRetryOutcome(1); // 2ª tentativa falhou -> tenta 3ª
assert.strictEqual(retry2.shouldRetry, true);
assert.strictEqual(retry2.nextAttempt, 2);

const retry3 = decideBatchRetryOutcome(2); // 3ª tentativa falhou -> pula para próxima
assert.strictEqual(retry3.shouldRetry, false);
assert.strictEqual(retry3.nextAttempt, 3);
console.log('✅ [TEST 26] Reenvio automático de até 3 tentativas por aula validado!');

// 27. Confirmação estrita (sem falso positivo quando ausente na tabela) + detecção do círculo azul do calendário
const recUnconfirmed = reconcileInFlightBatchDate(mockQueue, new Set(), { hasError: false, hasSuccess: false, messages: [] });
assert.strictEqual(recUnconfirmed.status, 'error', 'Sem confirmação na tabela nem Growl de sucesso, NÃO pode marcar como salva');
assert.strictEqual(isChromaticBackgroundColor('rgb(126, 200, 242)'), true, 'Círculo azul claro deve ser detectado como registrado');
assert.strictEqual(isChromaticBackgroundColor('rgb(255, 255, 255)'), false, 'Fundo branco (dia não registrado) deve retornar false');
assert.strictEqual(isChromaticBackgroundColor('rgba(0, 0, 0, 0)'), false, 'Fundo transparente deve retornar false');
assert.strictEqual(isChromaticBackgroundColor('rgb(240, 240, 240)'), false, 'Cinza neutro da célula deve retornar false');
console.log('✅ [TEST 27] Confirmação estrita + detecção do círculo azul de dias registrados validada!');

// 28. Prompt multi-diários com quantidade variável de aulas por dia da semana (ex: Qua = 2 aulas, Qui = 3 aulas)
const mockMatScan = {
  success: true,
  diary: {
    serie: 'CICLO IV',
    ciclo: 'IV',
    turma: 'UNICA',
    turno: 'NOITE',
    disciplina: 'LINGUAGEM MATEMÁTICA',
    label: 'LINGUAGEM MATEMÁTICA • CICLO IV • Turma Única • NOITE',
  },
  recommendedSheetName: 'Linguagem Matemática - IV',
  year: 2026,
  dates: [
    { date: '02/12/2026', isoDate: '2026-12-02', weekday: 'Quarta-feira', weekdayIndex: 3, lessonsCount: 2, alreadyRegistered: false, isFuture: false },
    { date: '03/12/2026', isoDate: '2026-12-03', weekday: 'Quinta-feira', weekdayIndex: 4, lessonsCount: 3, alreadyRegistered: false, isFuture: false },
  ],
  pendingDates: [
    { date: '02/12/2026', isoDate: '2026-12-02', weekday: 'Quarta-feira', weekdayIndex: 3, lessonsCount: 2, alreadyRegistered: false, isFuture: false },
    { date: '03/12/2026', isoDate: '2026-12-03', weekday: 'Quinta-feira', weekdayIndex: 4, lessonsCount: 3, alreadyRegistered: false, isFuture: false },
  ],
  registeredDates: [],
  futureDates: [],
  weekdayLessonsMap: { 3: 2, 4: 3 },
  weekdayLessonsSummary: 'Qua: 2 aulas · Qui: 3 aulas',
};

const multiPrompt = buildMultiDiaryIescolarAiPrompt([mockScan, mockMatScan], { targetAi: 'chatgpt' });
assert(multiPrompt.includes('DIÁRIO 1: Pensamento Computacional - IV'), 'Deve incluir o Diário 1');
assert(multiPrompt.includes('DIÁRIO 2: Linguagem Matemática - IV'), 'Deve incluir o Diário 2');
assert(multiPrompt.includes('02/12/2026 (Quarta-feira) — 2 aulas'), 'Deve informar 2 aulas na quarta');
assert(multiPrompt.includes('03/12/2026 (Quinta-feira) — 3 aulas'), 'Deve informar 3 aulas na quinta');
assert(multiPrompt.includes('Planejamento_iEscolar_2_Diarios.xlsx'), 'Deve pedir um único Excel com 2 abas');
console.log('✅ [TEST 28] Prompt multi-diários com tempos reais (Qua: 2 aulas · Qui: 3 aulas) validado!');

// 29. Seleção automática de HABILIDADES BNCC (código explícito, cruzamento semântico quando planilha vem vazia e fallback)
const realBnccOptions = [
  'Selecione',
  '(EF06CO01) Classificar informações, agrupando-as em coleções (conjuntos) e associando cada coleção a um tipo de dado.',
  '(EF06CO07) Compreender o papel e o impacto das tecnologias digitais no cotidiano e na sociedade.',
  '(EF06CO09) Apresentar conduta e linguagem apropriadas ao se comunicar em ambiente digital.',
];

// 29.1 Planilha com BNCC vazia -> cruza com Conteúdo ("uso de tecnologias no cotidiano")
const bnccSemantic = matchIescolarBnccOptions(
  undefined,
  'Acolhida, apresentação da disciplina de Pensamento Computacional e diagnóstico inicial sobre o uso de tecnologias no cotidiano',
  'Aula expositiva dialogada',
  realBnccOptions
);
assert.strictEqual(bnccSemantic.selected.length >= 1, true, 'Deve selecionar ao menos 1 habilidade BNCC mesmo com coluna BNCC vazia');
assert(
  bnccSemantic.selected[0].includes('EF06CO07'),
  `Deve selecionar EF06CO07 por afinidade semântica com tecnologias/cotidiano, obteve: ${bnccSemantic.selected[0]}`
);

// 29.2 Planilha com código explícito
const bnccExplicit = matchIescolarBnccOptions('EF06CO09', 'Cidadania digital', undefined, realBnccOptions);
assert.strictEqual(bnccExplicit.selected.length, 1);
assert(bnccExplicit.selected[0].includes('EF06CO09'));

// 29.3 Tópico genérico sem palavras-chave coincidentes -> fallback nunca deixa vazio
const bnccFallback = matchIescolarBnccOptions(undefined, 'Atividade livre em sala', undefined, realBnccOptions);
assert.strictEqual(bnccFallback.selected.length, 1, 'Fallback deve garantir que HABILIDADES BNCC não fique vazio');
assert.notStrictEqual(bnccFallback.selected[0], 'Selecione', 'Nunca deve selecionar placeholder');
console.log(`✅ [TEST 29] Matching inteligente de HABILIDADES BNCC validado (${bnccSemantic.selected[0].slice(0, 45)}...)!`);

// 30. Seleção garantida em METODOLOGIAS (nunca deixa vazio mesmo com texto genérico/vazio)
const metGuaranteed1 = selectIescolarMethodologyOptions(
  undefined,
  'Acolhida e diagnóstico inicial sobre tecnologias no cotidiano',
  'Quadro branco, marcador, ficha diagnóstica impressa',
  realIescolarMetLabels
);
assert(metGuaranteed1.selected.length >= 1, 'Deve inferir metodologia a partir do tema/recursos quando metodologia vier vazia');

const metGuaranteed2 = selectIescolarMethodologyOptions(
  'Texto totalmente genérico sem palavras-chave',
  'Introdução geral',
  undefined,
  realIescolarMetLabels
);
assert(metGuaranteed2.selected.includes('Aula expositiva e/ou dialogada'), 'Deve usar fallback oficial "Aula expositiva e/ou dialogada"');
console.log(`✅ [TEST 30] Seleção garantida em METODOLOGIAS validada (${metGuaranteed1.selected.join(' + ')})!`);

// 31. Automação de p:selectCheckboxMenu com painel renderizado fora do formulário (document.body) e header "Selecionar todos"
function createMenuDomMock() {
  const createEl = (tag, attrs = {}, children = []) => {
    const el = {
      tagName: tag.toUpperCase(),
      id: attrs.id || '',
      className: attrs.className || '',
      textContent: attrs.textContent || '',
      checked: Boolean(attrs.checked),
      disabled: Boolean(attrs.disabled),
      style: attrs.style || {},
      children: [],
      parentElement: null,
      _attrs: { ...attrs },
      getAttribute(name) {
        if (name === 'style') return typeof this.style === 'string' ? this.style : (this._attrs.styleStr || '');
        return this._attrs[name] || null;
      },
      classList: {
        contains: c => el.className.split(/\s+/).includes(c),
        add: c => {
          const set = new Set(el.className.split(/\s+/).filter(Boolean));
          set.add(c);
          el.className = Array.from(set).join(' ');
        },
        remove: c => {
          el.className = el.className.split(/\s+/).filter(x => x && x !== c).join(' ');
        },
      },
      closest(sel) {
        const cls = sel.startsWith('.') ? sel.slice(1) : null;
        let curr = this;
        while (curr) {
          if (cls && curr.classList.contains(cls)) return curr;
          if (!cls && curr.tagName.toLowerCase() === sel.toLowerCase()) return curr;
          curr = curr.parentElement;
        }
        return null;
      },
      querySelectorAll(selector) {
        const out = [];
        const parts = selector.split(',').map(s => s.trim());
        const matchPart = (node, p) => {
          const tokens = p.split(/\s+|>+/).filter(Boolean);
          const last = tokens[tokens.length - 1];
          if (!last) return false;
          if (last.startsWith('.')) {
            const cls = last.slice(1);
            if (!node.classList.contains(cls)) return false;
          } else if (last.includes('.')) {
            const [t, cls] = last.split('.');
            if (node.tagName.toLowerCase() !== t.toLowerCase() || !node.classList.contains(cls)) return false;
          } else if (last.includes('[')) {
            const tag = last.split('[')[0];
            if (tag && node.tagName.toLowerCase() !== tag.toLowerCase()) return false;
            if (last.includes('type="checkbox"') && node._attrs.type !== 'checkbox') return false;
          } else if (node.tagName.toLowerCase() !== last.toLowerCase()) {
            return false;
          }
          if (tokens.length > 1) {
            const ancestorSel = tokens[0];
            let pNode = node.parentElement;
            let matchedAnc = false;
            while (pNode) {
              if (ancestorSel.startsWith('.') && pNode.classList.contains(ancestorSel.slice(1))) {
                matchedAnc = true;
                break;
              }
              if (!ancestorSel.startsWith('.') && pNode.tagName.toLowerCase() === ancestorSel.split('.')[0].toLowerCase()) {
                matchedAnc = true;
                break;
              }
              pNode = pNode.parentElement;
            }
            if (!matchedAnc) return false;
          }
          return true;
        };
        const walk = curr => {
          for (const ch of curr.children) {
            for (const p of parts) {
              if (matchPart(ch, p)) {
                out.push(ch);
                break;
              }
            }
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
      },
      click() {
        if (this._onClick) this._onClick();
      },
    };
    for (const c of children) {
      c.parentElement = el;
      el.children.push(c);
    }
    return el;
  };

  const makeMenuAndPanel = (menuId, labelTitle, optionsList, preCheckedIdx = -1) => {
    const trigger = createEl('div', { className: 'ui-selectcheckboxmenu-trigger' });
    const menu = createEl('div', { id: menuId, className: 'ui-selectcheckboxmenu ui-widget' }, [trigger]);
    const fieldBlock = createEl('div', {}, [
      createEl('label', { textContent: labelTitle }),
      menu,
    ]);

    const headerChkBox = createEl('div', { className: 'ui-chkbox-box' });
    const header = createEl('div', { className: 'ui-selectcheckboxmenu-header' }, [
      createEl('div', { className: 'ui-chkbox' }, [headerChkBox]),
      createEl('a', { className: 'ui-selectcheckboxmenu-close' }),
    ]);

    const liNodes = optionsList.map((optText, idx) => {
      const wasChecked = idx === preCheckedIdx;
      const box = createEl('div', { className: wasChecked ? 'ui-chkbox-box ui-state-active' : 'ui-chkbox-box' });
      const inp = createEl('input', { type: 'checkbox', checked: wasChecked });
      const lbl = createEl('label', { textContent: optText });
      const li = createEl('li', { className: 'ui-selectcheckboxmenu-item' }, [
        createEl('div', { className: 'ui-chkbox' }, [box, inp]),
        lbl,
      ]);
      box._onClick = () => {
        inp.checked = !inp.checked;
        if (inp.checked) box.classList.add('ui-state-active');
        else box.classList.remove('ui-state-active');
      };
      return { li, inp, box, optText };
    });

    const ul = createEl('ul', { className: 'ui-selectcheckboxmenu-items' }, liNodes.map(x => x.li));
    const panel = createEl('div', { id: `${menuId}_panel`, className: 'ui-selectcheckboxmenu-panel', styleStr: 'display: none;' }, [
      header,
      createEl('div', { className: 'ui-selectcheckboxmenu-items-wrapper' }, [ul]),
    ]);

    trigger._onClick = () => {
      const hidden = panel._attrs.styleStr.includes('none');
      panel._attrs.styleStr = hidden ? 'display: block;' : 'display: none;';
    };
    header.querySelector('.ui-selectcheckboxmenu-close')._onClick = () => {
      panel._attrs.styleStr = 'display: none;';
    };

    return { fieldBlock, menu, panel, liNodes, headerChkBox };
  };

  const bnccMock = makeMenuAndPanel('formRegistroAula:checkExperienceValues', 'HABILIDADES BNCC', realBnccOptions, 1);
  const metMock = makeMenuAndPanel(
    'formRegistroAula:metodologiasMenu',
    'METODOLOGIAS',
    ['Aula expositiva e/ou dialogada', 'Atividades de fixação de aprendizagem', 'Atividades de verificação de aprendizagem'],
    -1
  );

  const form = createEl('form', { id: 'formRegistroAula' }, [bnccMock.fieldBlock, metMock.fieldBlock]);
  const body = createEl('div', {}, [form, bnccMock.panel, metMock.panel]);

  return { body, form, bnccMock, metMock };
}

const mockDom = createMenuDomMock();
const prevDoc = globalThis.document;
globalThis.document = {
  body: mockDom.body,
  getElementById: id => {
    if (id === mockDom.bnccMock.panel.id) return mockDom.bnccMock.panel;
    if (id === mockDom.metMock.panel.id) return mockDom.metMock.panel;
    return null;
  },
  querySelector: sel => mockDom.body.querySelector(sel),
  querySelectorAll: sel => mockDom.body.querySelectorAll(sel),
};

try {
  const foundBnccMenu = findSelectCheckboxMenuByLabel(['HABILIDADES BNCC'], mockDom.form);
  const foundMetMenu = findSelectCheckboxMenuByLabel(['METODOLOGIAS'], mockDom.form);
  assert.strictEqual(foundBnccMenu.menuId, 'formRegistroAula:checkExperienceValues', 'Deve achar menu de BNCC');
  assert.strictEqual(foundMetMenu.menuId, 'formRegistroAula:metodologiasMenu', 'Deve achar menu de Metodologias');

  // Testa seleção de BNCC no painel fora do form (desmarcando EF06CO01 antigo e marcando EF06CO07)
  const resBnccMenu = await applySelectCheckboxMenuSelections(foundBnccMenu.menu, available =>
    matchIescolarBnccOptions(undefined, 'Tecnologias digitais no cotidiano', undefined, available).selected
  );
  assert.strictEqual(resBnccMenu.foundPanel, true);
  assert.strictEqual(mockDom.bnccMock.liNodes[1].inp.checked, false, 'Item antigo (EF06CO01) deve ser desmarcado');
  assert.strictEqual(mockDom.bnccMock.liNodes[2].inp.checked, true, 'Item compatível (EF06CO07) deve ser marcado');
  assert.strictEqual(mockDom.bnccMock.headerChkBox.classList.contains('ui-state-active'), false, 'Header "Selecionar todos" NÃO deve ser clicado');
  assert(mockDom.bnccMock.panel._attrs.styleStr.includes('none'), 'Painel deve fechar ao concluir');

  // Testa seleção de METODOLOGIAS no painel fora do form
  const resMetMenu = await applySelectCheckboxMenuSelections(foundMetMenu.menu, available =>
    selectIescolarMethodologyOptions('Aula expositiva dialogada e ficha diagnóstica', 'Acolhida', undefined, available).selected
  );
  assert.strictEqual(resMetMenu.foundPanel, true);
  assert.strictEqual(mockDom.metMock.liNodes[0].inp.checked, true, 'Aula expositiva e/ou dialogada deve ser marcada');
  assert.strictEqual(mockDom.metMock.liNodes[2].inp.checked, true, 'Atividades de verificação de aprendizagem deve ser marcada');
  assert(mockDom.metMock.panel._attrs.styleStr.includes('none'), 'Painel de metodologias deve fechar ao concluir');

  console.log('✅ [TEST 31] Automação completa de p:selectCheckboxMenu (painéis no body, anti-"Selecionar todos", toggle & close) validada!');

  // 32. Disciplina sem nenhuma habilidade BNCC no diário (ex: Pensamento Computacional) fecha o painel vazio sem travar
  const origLiNodes = mockDom.bnccMock.panel.children[1].children[0].children;
  mockDom.bnccMock.panel.children[1].children[0].children = [];
  const resEmptyMenu = await applySelectCheckboxMenuSelections(foundBnccMenu.menu, available => available);
  assert.strictEqual(resEmptyMenu.foundPanel, true);
  assert.strictEqual(resEmptyMenu.availableCount, 0);
  assert.strictEqual(resEmptyMenu.selectedLabels.length, 0);
  assert(mockDom.bnccMock.panel._attrs.styleStr.includes('none'), 'Painel vazio deve ser fechado após verificação');
  mockDom.bnccMock.panel.children[1].children[0].children = origLiNodes;

  // Simula retentativa automática quando o painel falha na 1ª abertura e abre na 2ª
  let triggerClicks = 0;
  const metTrigger = foundMetMenu.menu.querySelector('.ui-selectcheckboxmenu-trigger');
  const origTriggerClick = metTrigger._onClick;
  metTrigger._onClick = () => {
    triggerClicks++;
    if (triggerClicks === 1) {
      // 1ª tentativa não abre o painel
      return;
    }
    origTriggerClick();
  };
  const resRetryMenu = await applySelectCheckboxMenuSelections(foundMetMenu.menu, available =>
    selectIescolarMethodologyOptions(undefined, 'Aula expositiva', undefined, available).selected
  );
  assert.strictEqual(resRetryMenu.foundPanel, true, 'Deve recuperar na 2ª tentativa');
  assert(resRetryMenu.selectedLabels.length >= 1, 'Deve marcar metodologia após retentativa');
  assert(triggerClicks >= 2, 'Deve ter executado retentativa automática');
  console.log('✅ [TEST 32] Painel vazio (0 BNCC) fechado corretamente + retentativa automática de menu validada!');

  // 33. Prompt Multi-Diários com catálogo real de BNCC em Matemática e aviso de ausência de BNCC em Pensamento Computacional
  const pcScanNoBncc = {
    ...mockScan,
    bnccOptions: undefined,
    methodologyOptions: ['Aula expositiva e/ou dialogada', 'Práticas laboratoriais- (Robótica, Matemática ou Ciências)'],
    detectedEditors: ['CONTEÚDO', 'RECURSOS DIDÁTICOS'],
  };
  const matScanWithBncc = {
    ...mockMatScan,
    bnccOptions: [
      '(EF06MA01) Comparar, ordenar, ler e escrever números naturais.',
      '(EF06MA03) Resolver e elaborar problemas que envolvam cálculos com números naturais.',
    ],
    methodologyOptions: ['Aula expositiva e/ou dialogada', 'Atividades de fixação de aprendizagem'],
    detectedEditors: ['CONTEÚDO', 'RECURSOS DIDÁTICOS'],
  };

  const smartMultiPrompt = buildMultiDiaryIescolarAiPrompt([pcScanNoBncc, matScanWithBncc], { targetAi: 'chatgpt' });
  assert(smartMultiPrompt.includes('NENHUMA habilidade BNCC cadastrada neste diário no portal'), 'Deve avisar quando o diário não tem BNCC no portal');
  assert(smartMultiPrompt.includes('EF06MA01') && smartMultiPrompt.includes('EF06MA03'), 'Deve incluir as habilidades BNCC reais do diário que possui catálogo');
  assert(smartMultiPrompt.includes('Práticas laboratoriais- (Robótica, Matemática ou Ciências)'), 'Deve incluir metodologias reais capturadas do diário');
  assert(smartMultiPrompt.includes('USE EXCLUSIVAMENTE códigos/habilidades desta lista'), 'Deve proibir inventar códigos BNCC inexistentes');
  console.log('✅ [TEST 33] Prompt inteligente multi-diários com catálogo real de BNCC e Metodologias validado!');

  // 34. Seleção real de "* Aula(s):" via PrimeFaces p:selectCheckboxMenu multiple="true" (chips no form + painel no body)
  const buildCheckAulasMock = (itemsSpec, initialTokenLabels = []) => {
    const createNode = (tag, attrs = {}, children = []) => {
      const classes = new Set((attrs.className || '').split(/\s+/).filter(Boolean));
      const el = {
        tagName: tag.toUpperCase(),
        id: attrs.id || '',
        type: attrs.type || '',
        checked: Boolean(attrs.checked),
        disabled: Boolean(attrs.disabled),
        textContent: attrs.textContent || '',
        parentElement: null,
        children: [],
        isConnected: true,
        _attrs: { ...attrs },
        _onClick: attrs.onClick || null,
        classList: {
          contains: c => classes.has(c),
          add: c => classes.add(c),
          remove: c => classes.delete(c),
        },
        get className() {
          return Array.from(classes).join(' ');
        },
        getAttribute(name) {
          if (name === 'style') return this._attrs.styleStr || '';
          return this._attrs[name] || null;
        },
        closest(sel) {
          let cur = this;
          while (cur) {
            if (cur._matches(sel)) return cur;
            cur = cur.parentElement;
          }
          return null;
        },
        _matches(selector) {
          return selector.split(',').map(s => s.trim()).some(part => {
            if (part.includes(' ')) {
              const segs = part.split(/\s+/).filter(Boolean);
              const last = segs[segs.length - 1];
              if (!this._matches(last)) return false;
              let anc = this.parentElement;
              for (let i = segs.length - 2; i >= 0; i--) {
                let matchedAnc = false;
                while (anc) {
                  if (anc._matches(segs[i])) {
                    matchedAnc = true;
                    anc = anc.parentElement;
                    break;
                  }
                  anc = anc.parentElement;
                }
                if (!matchedAnc) return false;
              }
              return true;
            }
            const idContainsMatch = part.match(/\[id\*="([^"]+)"\]/);
            if (idContainsMatch && !this.id.includes(idContainsMatch[1])) return false;
            const stripped = part.replace(/\[[^\]]+\]/g, '');
            const tagM = stripped.match(/^([a-z0-9]+)/i);
            if (tagM && this.tagName !== tagM[1].toUpperCase()) return false;
            const classMatches = [...stripped.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map(m => m[1]);
            for (const c of classMatches) {
              if (!this.classList.contains(c)) return false;
            }
            return true;
          });
        },
        querySelectorAll(selector) {
          const out = [];
          const walk = n => {
            for (const ch of n.children) {
              if (ch._matches(selector)) out.push(ch);
              walk(ch);
            }
          };
          walk(this);
          return out;
        },
        querySelector(selector) {
          return this.querySelectorAll(selector)[0] || null;
        },
        click() {
          if (this._onClick) this._onClick();
        },
      };
      for (const c of children) {
        c.parentElement = el;
        el.children.push(c);
      }
      return el;
    };

    const tokensContainer = createNode('ul', { className: 'ui-selectcheckboxmenu-multiple-container' });
    const addToken = text => {
      const tok = createNode('li', { className: 'ui-selectcheckboxmenu-token', textContent: text });
      tok.parentElement = tokensContainer;
      tokensContainer.children.push(tok);
    };
    initialTokenLabels.forEach(addToken);

    const trigger = createNode('div', { className: 'ui-selectcheckboxmenu-trigger' });
    const menu = createNode(
      'div',
      { id: 'formRegistroAula:checkAulas', className: 'ui-selectcheckboxmenu ui-widget' },
      [tokensContainer, trigger]
    );
    const fieldBlock = createNode('div', {}, [
      createNode('label', { textContent: '* Aula(s):' }),
      menu,
    ]);

    const closeBtn = createNode('a', { className: 'ui-selectcheckboxmenu-close' });
    const header = createNode('div', { className: 'ui-selectcheckboxmenu-header' }, [closeBtn]);

    const liNodes = itemsSpec.map((spec, idx) => {
      const box = createNode('div', {
        className: `ui-chkbox-box${spec.checked ? ' ui-state-active' : ''}${spec.disabled ? ' ui-state-disabled' : ''}`,
      });
      const inp = createNode('input', {
        id: `formRegistroAula:checkAulas:${idx}`,
        type: 'checkbox',
        checked: Boolean(spec.checked),
        disabled: Boolean(spec.disabled),
      });
      const lbl = createNode('label', { textContent: spec.label });
      const li = createNode('li', { className: `ui-selectcheckboxmenu-item${spec.disabled ? ' ui-state-disabled' : ''}` }, [
        createNode('div', { className: 'ui-chkbox' }, [box, inp]),
        lbl,
      ]);
      box._onClick = () => {
        if (inp.disabled) return;
        inp.checked = !inp.checked;
        if (inp.checked) {
          box.classList.add('ui-state-active');
          addToken(spec.label);
        } else {
          box.classList.remove('ui-state-active');
        }
      };
      return { li, inp, box };
    });

    const ul = createNode('ul', { className: 'ui-selectcheckboxmenu-items' }, liNodes.map(x => x.li));
    const panel = createNode(
      'div',
      { id: 'formRegistroAula:checkAulas_panel', className: 'ui-selectcheckboxmenu-panel', styleStr: 'display: none;' },
      [header, createNode('div', { className: 'ui-selectcheckboxmenu-items-wrapper' }, [ul])]
    );

    let triggerClicksCount = 0;
    trigger._onClick = () => {
      triggerClicksCount++;
      const hidden = panel._attrs.styleStr.includes('none');
      panel._attrs.styleStr = hidden ? 'display: block;' : 'display: none;';
    };
    closeBtn._onClick = () => {
      panel._attrs.styleStr = 'display: none;';
    };

    const form = createNode('form', { id: 'formRegistroAula' }, [fieldBlock]);
    const body = createNode('div', {}, [form, panel]);

    return { body, form, menu, panel, liNodes, getTriggerClicks: () => triggerClicksCount };
  };

  // 34.1: 2 aulas já pré-selecionadas como chips (não abre menu nem dispara falso aviso)
  const caTwoPre = buildCheckAulasMock(
    [
      { label: 'NOITE - Aula 4 - LINGUAGEM MATEMÁTICA', checked: true, disabled: true },
      { label: 'NOITE - Aula 5 - LINGUAGEM MATEMÁTICA', checked: true, disabled: true },
    ],
    ['NOITE - Aula 4 - LINGUAGEM MATEMÁTICA', 'NOITE - Aula 5 - LINGUAGEM MATEMÁTICA']
  );
  globalThis.document = {
    body: caTwoPre.body,
    getElementById: id => (id === caTwoPre.panel.id ? caTwoPre.panel : null),
    querySelector: sel => caTwoPre.body.querySelector(sel),
    querySelectorAll: sel => caTwoPre.body.querySelectorAll(sel),
  };
  const resPre2 = await selectIescolarCheckAulas(caTwoPre.form, 2);
  assert.strictEqual(resPre2.foundControl, true, 'Deve reconhecer checkAulas p:selectCheckboxMenu com 2 chips');
  assert.strictEqual(resPre2.selected, 2, 'Deve confirmar 2 aulas já pré-selecionadas');
  assert.strictEqual(caTwoPre.getTriggerClicks(), 0, 'Não deve clicar no dropdown quando 2 chips já estão selecionados');

  // 34.2: Apenas 1 aula pré-selecionada, mas 2ª aula está disponível no painel no body -> abre, marca e fecha!
  const caOneOfTwo = buildCheckAulasMock(
    [
      { label: 'NOITE - Aula 4 - LINGUAGEM MATEMÁTICA', checked: true, disabled: false },
      { label: 'NOITE - Aula 5 - LINGUAGEM MATEMÁTICA', checked: false, disabled: false },
    ],
    ['NOITE - Aula 4 - LINGUAGEM MATEMÁTICA']
  );
  globalThis.document = {
    body: caOneOfTwo.body,
    getElementById: id => (id === caOneOfTwo.panel.id ? caOneOfTwo.panel : null),
    querySelector: sel => caOneOfTwo.body.querySelector(sel),
    querySelectorAll: sel => caOneOfTwo.body.querySelectorAll(sel),
  };
  const resOneOfTwo = await selectIescolarCheckAulas(caOneOfTwo.form, 2);
  assert.strictEqual(resOneOfTwo.foundControl, true, 'Deve localizar checkAulas quando 1 de 2 aulas vem marcada');
  assert.strictEqual(resOneOfTwo.selected, 2, 'Deve selecionar automaticamente a 2ª aula disponível no painel');
  assert.strictEqual(caOneOfTwo.liNodes[1].inp.checked, true, 'Checkbox da 2ª aula deve ficar marcado');
  assert(caOneOfTwo.panel._attrs.styleStr.includes('none'), 'Painel de checkAulas deve fechar após marcar');

  // 34.3: Planilha prevê 2 aulas, mas o portal só tem 1 aula disponível no dia -> retorna foundControl=true, selected=1
  const caOnlyOne = buildCheckAulasMock(
    [{ label: 'NOITE - Aula 4 - LINGUAGEM MATEMÁTICA', checked: true, disabled: true }],
    ['NOITE - Aula 4 - LINGUAGEM MATEMÁTICA']
  );
  globalThis.document = {
    body: caOnlyOne.body,
    getElementById: id => (id === caOnlyOne.panel.id ? caOnlyOne.panel : null),
    querySelector: sel => caOnlyOne.body.querySelector(sel),
    querySelectorAll: sel => caOnlyOne.body.querySelectorAll(sel),
  };
  const resOnlyOne = await selectIescolarCheckAulas(caOnlyOne.form, 2);
  assert.strictEqual(resOnlyOne.foundControl, true, 'Deve localizar checkAulas mesmo quando o portal só tem 1 aula');
  assert.strictEqual(resOnlyOne.selected, 1, 'Deve reportar exatamente 1 aula disponível no portal');
  console.log('✅ [TEST 34] Seleção de "* Aula(s):" (p:selectCheckboxMenu com chips + painel no body + 1 de 2 aulas) validada!');

  // 35. Proteção anti-reset: checkbox "Houve reposição para o dia?" nunca pode ser tocado como metodologia
  assert.strictEqual(
    isUnrelatedMethodologyCheckbox({ id: 'formRegistroAula:j_idt115_input' }, 'Houve reposição para o dia?'),
    true,
    'Checkbox "Houve reposição para o dia?" deve ser rigorosamente ignorado'
  );
  assert.strictEqual(
    isUnrelatedMethodologyCheckbox({ id: 'formRegistroAula:checkAulas:0' }, 'NOITE - Aula 5 - PENSAMENTO COMPUTACIONAL'),
    true,
    'Checkbox de aula não pode ser tratado como metodologia'
  );
  assert.strictEqual(
    isUnrelatedMethodologyCheckbox({ id: 'formRegistroAula:j_idt147:0:j_idt153:4' }, 'Aula expositiva e/ou dialogada'),
    false,
    'Checkbox real de metodologia deve ser permitido'
  );
  console.log('✅ [TEST 35] Proteção contra clique acidental em "Houve reposição para o dia?" validada!');
} finally {
  globalThis.document = prevDoc;
}

console.log('--- TODOS OS TESTES PASSARAM COM SUCESSO! ---');
