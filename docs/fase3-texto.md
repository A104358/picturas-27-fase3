# Fase 3 — Texto e legendas

Origem: **PL3-G7/UC-VID-004** (Sobreposição de legendas e texto). Só se descreve o que muda face à origem.
Matéria-prima para as secções 2 a 7 do relatório.

## 1. Caso de uso revisto — UC-F3-02 Sobrepor texto e legendas

| Aspeto | Origem | Fase 3 | Porquê |
|---|---|---|---|
| Tipos de media | Só vídeo | Imagem e vídeo, com o mesmo desenho | Ferramentas polimórficas da base |
| Combinação | Operação isolada, cria nova versão do vídeo | Passo do pipeline, aplicado ao lote | Modelo de pipeline por projeto |
| Destino de cada bloco | O vídeo aberto | Todos os ficheiros, todos os vídeos ou um só ficheiro | Um projeto tem vários ficheiros |
| Tempos | No vídeo original | No vídeo tal como está nesse ponto do pipeline; ignorados nas imagens | Cortes e velocidade podem vir antes ou depois |
| Fim do bloco | Obrigatório, dentro da duração | Pode ficar aberto («até ao fim»); se passar do fim, é cortado | O mesmo bloco serve vídeos com durações diferentes |
| Blocos sobrepostos no tempo | Permitidos | Permitidos; na mesma posição, são empilhados | Evita texto ilegível |
| Posição | Coordenadas livres | Nove posições | Funciona com qualquer proporção de imagem |
| Faixa de legendas separada (Soft-sub) | Só Premium | Fora do âmbito | Não existe em imagens; o texto gravado funciona em qualquer leitor |
| Limite de blocos | 20 no Registado, sem limite no Premium | 20 e 500, configuráveis | Limite técnico para o tamanho dos pedidos |

**Fluxo:** o utilizador cria blocos ou importa um SRT/VTT, ajusta texto, tempo, estilo e destino sobre um esboço
imediato, pré-visualiza, guarda e aplica. **Regras:** exige conta; as legendas importadas ficam só no vídeo aberto;
cada vídeo com texto conta como uma operação, e um vídeo sem blocos seus não é cobrado.

**Fronteira com `subtitles`:** essa ferramenta reconhece a fala automaticamente e não é editável. Esta desenha o
texto que o utilizador escreve ou importa. Podem ser usadas juntas.

## 2. Requisitos e rastreabilidade

Testes: `PY` = `Tools/text_overlay/tests/`, `VID` = `Tools/video/tests/test_text_overlay.py`,
`JS` = `projects/tests/text-overlay.test.js`, `CAP` = `frontend/tests/captions.test.mjs`,
`E2E` = `tests/e2e/text-overlay.test.mjs`, `UI` = verificação num navegador.

| Requisito | Descrição | Origem | Componente | Teste | Resultado (30/12) |
|---|---|---|---|---|---|
| REQ-F3-TXT-001 | Desenhar vários blocos com texto, tamanho, cor, negrito, caixa e posição | TXT-001, 003, 010 | `text_overlay.py` | PY, VID, E2E | Passa |
| REQ-F3-TXT-002 | Mostrar cada bloco em [início, fim[, com precisão de um fotograma | TXT-010, 011 | `video_tool` | VID, E2E | Passa |
| REQ-F3-TXT-003 | Tempos relativos ao ponto do pipeline, com cortes e velocidade antes ou depois | Novo | `video_processor.py` | VID | Passa |
| REQ-F3-TXT-004 | Dirigir cada bloco a todos os ficheiros, aos vídeos ou a um só | Novo | `projects/utils/textOverlay.js` | JS, E2E | Passa |
| REQ-F3-TXT-005 | Desenhar carateres que a fonte principal não tem, com fontes de recurso | TXT-005 | `text_overlay.py` | PY | Passa |
| REQ-F3-TXT-006 | Importar SRT e VTT em UTF-8, um bloco editável por legenda | TXT-002, 008 | `frontend/lib/captions.ts` | CAP, UI | Passa |
| REQ-F3-TXT-007 | Recusar ficheiros noutra codificação ou com erros, indicando a causa e a linha | TXT-009 | `frontend/lib/captions.ts` | CAP, UI | Passa |
| REQ-F3-TXT-008 | Recusar utilizadores anónimos; 20 blocos no gratuito, 500 no Premium | TXT-007, 012 | `projects` | JS, E2E, UI | Passa |
| REQ-F3-TXT-009 | Mostrar o texto de imediato sobre a imagem ou o vídeo durante a edição | TXT-001 | `text-sketch.tsx` | UI | Passa |
| REQ-F3-TXT-010 | A pré-visualização do vídeo mostra o primeiro bloco, mesmo que comece tarde | Novo | `video_processor.py` | VID | Passa |
| REQ-F3-TXT-011 | Recusar parâmetros desconhecidos, incluindo caminhos de ficheiros | Novo | `projects/utils/textOverlay.js` | JS, E2E | Passa |
| REQ-F3-TXT-012 | Queimar 10 blocos em 1080p em ≤ 2,5× a duração do vídeo | TXT-006 | `video_tool` | Medição manual | 0,6× (20 s em 11,4 s; 4 CPU; 11,1 s sem texto) |

## 3. Decisões de arquitetura

- **DA-07 — Desenho com PIL, partilhado.** `Tools/utils/text_overlay.py` serve a ferramenta de imagem e o worker de
  vídeo. Alternativa rejeitada: libass, como na origem, que obrigava a ter ffmpeg na ferramenta de imagem.
- **DA-08 — Cada bloco é desenhado uma vez.** Fica em cache como camada transparente e só é colada em cada
  fotograma. Por isso o texto quase não acrescenta tempo ao processamento.
- **DA-09 — Relógio próprio.** O worker converte o instante de cada fotograma para o tempo do vídeo no ponto do
  pipeline onde está o texto. Assim mantém-se uma só descodificação.
- **DA-10 — O destino resolve-se no `projects`.** O worker recebe apenas os blocos do seu ficheiro.
- **DA-11 — SRT/VTT lido no navegador.** O resultado são blocos normais, que o servidor valida ao guardar. Evita
  um endpoint e guardar ficheiros que deixam de ser precisos.
- **DA-12 — Fonte escolhida por caráter.** DejaVu Sans primeiro, depois Noto (incluindo CJK) e Symbola. Um caráter sem
  fonte é recusado com o seu código, antes de descodificar o vídeo.

## 4. Reaproveitado, adaptado e reescrito

- **Reaproveitado:** requisitos, limites por perfil, regras de importação e fonte de recurso.
- **Adaptado:** modelo de bloco, com destino, fim aberto e posições fixas.
- **Reescrito:** desenho (libass → PIL), leitura de SRT/VTT, sincronização, API e interface.

## 5. Limitações

- Emojis a uma cor; sem escolha de fonte, itálico nem animações.
- Numa linha que mistura alfabetos com fontes diferentes, um deles da direita para a esquerda, a ordem pode falhar.
- O esboço da interface é aproximado; a pré-visualização é exata.
- Com `subtitles` antes do texto, a pré-visualização pode não mostrar blocos que comecem tarde.
- Se o worker recusar um caráter, a operação já foi cobrada (a base não devolve operações).
