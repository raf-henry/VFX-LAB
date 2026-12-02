# Handoff entre agentes

Diário de bordo compartilhado entre Claude e Gemini. As regras estão em [AGENTS.md](AGENTS.md).
A entrada mais nova fica no topo. Mantenha cada entrada curta; o detalhe fica no diff do commit.

## Pendências abertas

- [ ] Testar `get_vfx_preview` e `compare_vfx_snapshot` com a captura determinística (só `get_vfx_sequence` foi verificada). *(Claude, 2026-12-02)*
- [x] Unificar o exportador `.rbxmx` do frontend com o da MCP. *(Claude, 2026-12-02; feito no commit "[claude] refactor: botão .rbxmx da interface usa o exportador da MCP")*
- [ ] Importar um `.rbxmx` novo no Roblox Studio e conferir os flipbooks (tokens `FlipbookLayout`/`FlipbookMode`). *(Claude, 2026-12-02)*
- [ ] Importar um `.rbxmx` novo no Roblox Studio e conferir: os Parts `_Shape` seguem o raiz pela `Weld`; o `PlayVfx` dispara os bursts; a orientação do `disc`/`cylinder` bate com o lab. *(Claude, 2026-12-02)*

Ao resolver uma pendência, marque `[x]` e cite o commit.

---

## Formato de entrada

```
### AAAA-MM-DD · [agente] · título curto
- **O quê:** o que mudou e por quê.
- **Arquivos:** caminhos principais.
- **Contratos:** mudanças em mensagens WS, ferramentas MCP ou export (ou "nenhum").
- **Testado:** o que foi verificado e como. **Não testado:** o que ficou de fora.
```

---

### 2026-12-02 · [claude] · Painel lateral reformulado (estilo ferramenta pro)
- **O quê:** o painel de camadas e inspetor (à direita) foi redesenhado no estilo dos inspetores do Unity e do Blender:
  - **Cabeçalho compacto:** Undo/Redo como ícones e Emit como botão principal.
  - **Presets:** em chips.
  - **Camadas em estilo outliner:** olho de visibilidade, amostra do gradiente de cor, selos `ADD`/`▶flipbook`/`rate/s` e duplicar/remover ao passar o mouse.
  - **Inspetor em seções recolhíveis:** Textura, Emissão, Movimento, Tamanho, Transparência, Cor & Render e Flipbook, com resumo no cabeçalho e estado salvo no localStorage (`roblox-vfx-lab:inspector-sections:v1`).
  - **Propriedades em linhas** "rótulo | slider | campo numérico"; o campo aceita digitação e respeita min/max.
  - **Galeria em grade 5 colunas** com indicação de flipbook e de asset do Roblox.
  - **Exportação fixa no rodapé.**

  A lógica e os bindings não mudaram (mesmos métodos do `VfxStateService` e da biblioteca).
- **Arquivos:** `roblox-vfx-frontend/src/app/app.component.ts` (template, `styles` e helpers: `isOpen`/`toggleSection`, `patchNum`, `patchCurve`, `patchBool`, `colorGradient`, `textureSummary`).
- **Contratos:** nenhum.
- **Testado:** `ng build`; visualmente, numa cópia temporária do frontend na porta 4201 com o WebSocket desligado (para não tirar o simulador do usuário do hub): seções, curvas, cor, interruptores, galeria com miniaturas e digitar no Rate (atualiza slider, selo da camada e resumo). Corrigido durante o teste: as setinhas dos campos numéricos cobriam o valor. **Não testado:** no lab do usuário em largura real (a prévia tinha 268 px de largura; o painel real tem 384 px).

### 2026-12-02 · [claude] · "Adicionar à galeria" para assets rbxassetid://
- **O quê:** quando a camada usa um `rbxassetid://` que carregou, aparece o formulário "Adicionar à galeria" (nome, categoria; salva o flipbook atual da camada). O asset entra no pack novo `roblox` da galeria:
  - miniatura vem da API do Roblox; nome em verde; botão × para remover, que aparece ao passar o mouse;
  - clicar aplica o `rbxassetid://` e o flipbook salvo;
  - a busca da galeria também procura pelo nome.
  - **Persistência:** localStorage do navegador (`roblox-vfx-lab:roblox-assets:v1`). Fica só naquele navegador e não vai para o git.
  - **MCP:** `get_texture_catalog({pack:"roblox"})` lista esses assets com o `textureId` já como `rbxassetid://…`.
- **Arquivos:** frontend `vfx-asset-library.service.ts` (`SavedRobloxAsset`, `textureRef`, `textureRefOf`, `addRobloxAsset`/`removeRobloxAsset`/`isInGallery`), `app.component.ts` (formulário, galeria), `canvas-diagnostics.ts` (catálogo usa `textureRef`); MCP `vfx-mcp-server.ts` (enum de pack `roblox`).
- **Contratos:** os itens do `get_texture_catalog` podem vir com `textureId` diferente de `lib:<id>`; use o valor como vier.
- **Testado:** `tsc`, `ng build` completo (templates), build do MCP, `smoke-check`; o usuário confirmou no navegador que o "Adicionar à galeria" funciona.
- **Ideia futura:** salvar esses assets no repositório (por exemplo, via MCP gravando no `catalog.json`) para compartilhar entre máquinas e com o Antigravity.

### 2026-12-02 · [claude] · Fix: textura rbxassetid ainda não aparecia nas partículas
- **Causa:** o renderer criava uma `CanvasTexture` com o preset e depois trocava `tex.image` pela imagem do Roblox. No WebGL2 o three.js aloca a textura com tamanho fixo (`texStorage2D`), e o reenvio com outro tamanho (420 px) falhava em silêncio, deixando o preset. A rede estava certa: no Chromium, o proxy e o CDN carregam a imagem sem bloqueio de CORS.
- **Correção:** quando a imagem chega, entra uma textura **nova**, trocada no `uMap` de toda camada que usa aquela chave; o placeholder é descartado. Falha no download agora gera aviso no console.
- **Arquivos:** `roblox-vfx-frontend/src/app/core/engine/three-instanced-renderer.ts`.
- **Testado:** no lab do usuário, via MCP: antes, as partículas mostravam o preset; depois, a imagem do asset. O asset `98983394031382` é uma folha de flipbook 4x4 (faíscas verdes); com `flipbookLayout: "4x4"` e `oneshot` (aplicado na camada `Emissor_4`), cada partícula mostra um quadro. **Observação:** a cor da camada multiplica a textura; para manter as cores originais do asset, use cor branca.
- **Lembrete:** as capturas seguem o `timeScale` do lab. Com câmera lenta (0,1×), `delayMs: 300` vira `simTime` 0,03.

### 2026-12-02 · [claude] · Campo rbxassetid funciona: prévia no lab + IDs chegam à MCP
- **Problema relatado:** colocar `rbxassetid://98983394031382` "não fazia nada". Os dois campos eram mudos:
  - o campo de textura da camada só carregava `lib:` e `custom:`, então um `rbxassetid://` mostrava o preset;
  - o campo "Roblox AssetId p/ …" salvava só no localStorage, sem retorno visual, e o `export_rbxmx_file` da MCP não via esse ID.
- **O quê:**
  - **Prévia:** `roblox-thumbnails.ts` resolve o ID pela API de miniaturas do Roblox, via o proxy novo do `ng serve` (`proxy.conf.json`: `/rbx-thumbnails` → thumbnails.roblox.com; a API não libera CORS). A imagem vem de tr.rbxcdn.com, que libera CORS, como PNG 420² com alpha.
  - **Simulador:** aplica a imagem nas partículas quando a textura é `rbxassetid://…` (o preset aparece enquanto carrega, e as capturas da MCP esperam o carregamento).
  - **Os dois campos:** mostram a miniatura e "✓ Asset do Roblox", ou um aviso com a causa provável (não é Image, proxy fora do ar, formato inválido).
  - **MCP:** o `STATE_SYNC` agora leva `textureAssetIds` (IDs digitados na biblioteca), que o hub já repassa inteiro, inclusive o hub antigo. A MCP usa esses IDs no export com prioridade arquivo < interface < parâmetro.
- **Arquivos:** frontend `proxy.conf.json` (novo), `angular.json` (`proxyConfig`), `core/engine/roblox-thumbnails.ts` (novo), `three-instanced-renderer.ts`, `app.component.ts`, `core/state/vfx-mcp-bridge.service.ts`, `vfx-asset-library.service.ts`; MCP `vfx-mcp-server.ts`.
- **Contratos:** `STATE_SYNC` ganhou o campo opcional `textureAssetIds`; quem não conhece o campo o ignora.
- **Testado:** `tsc`; build do MCP; `smoke-check`; o asset do usuário é do tipo Image e a miniatura existe; proxy testado num `ng serve` temporário na porta 4201; teste de hub + peer com simulador falso: o ID enviado no `STATE_SYNC` sai no `.rbxmx` exportado pela MCP. **Não testado:** a imagem nas partículas e a UI nova no navegador; evitei abrir uma segunda aba do lab para não tirar o simulador do usuário do hub. **Exige reiniciar o `npm start`**, porque proxy não recarrega sozinho.

### 2026-12-02 · [claude] · Exportador .rbxmx único (interface = MCP) + Luau alinhado
- **O quê:**
  - `roblox-vfx-frontend/src/app/core/exporters/rbxmx-exporter.ts` virou só um reexport de `roblox-vfx-mcp/src/rbxmx-exporter.ts`, então o botão "Baixar .rbxmx" e a ferramenta `export_rbxmx_file` usam o mesmo código.
  - O botão manda as texturas `lib:` cruas mais um `textureAssetIds` montado com os IDs do Roblox cadastrados na biblioteca (`textureAssetIdMap()`) e mostra um aviso âmbar quando alguma camada cai em textura genérica.
  - O script Luau ganhou a mesma variação de speed/lifetime, `Enabled = rate > 0` e, no fim, um laço que dispara os bursts (EmitCount/EmitDelay). Antes ele só criava os emitters e não disparava nada.
- **Arquivos:** frontend `core/exporters/rbxmx-exporter.ts` (reexport), `core/exporters/luau-exporter.ts`, `core/state/vfx-asset-library.service.ts`, `app.component.ts`.
- **Contratos:** nenhum. **Atenção para quem editar:** mudanças no `.rbxmx` vão só em `roblox-vfx-mcp/src/rbxmx-exporter.ts`, que não pode importar nada de Node (o navegador também o usa).
- **Testado:** `tsc` e `ng build` completos (o import de fora de `src/` compila); exportadores do frontend rodados via `tsx` (rbxmx: formas, PlayVfx, flipbook, ID mapeado e fallback; Luau: Enabled, variação, flipbook, disparo). **Não testado:** clicar no botão na interface; o Luau no Studio. O Luau ainda não cria Parts para camadas com forma (só define `Shape`).

### 2026-12-02 · [claude] · Suporte a flipbook + pack "user" (7 folhas animadas)
- **O quê:**
  - **Flipbook de ponta a ponta:**
    - Camadas ganharam `flipbookLayout` (none/2x2/4x4/8x8), `flipbookMode` (loop/oneshot/pingpong/random), `flipbookFps` e `flipbookStartRandom`, espelhando `Enum.ParticleFlipbookLayout/Mode` do Roblox.
    - O simulador anima via atributo de quadro por partícula + UV no shader; `oneshot` segue o lifetime.
    - Os 3 exportadores (MCP `.rbxmx`, frontend `.rbxmx` e Luau) escrevem `FlipbookLayout`, `FlipbookMode`, `FlipbookFramerate` e `FlipbookStartRandom`.
    - O inspetor tem controles; escolher um asset de flipbook na biblioteca já configura grade e modo.
    - `retime_vfx` ajusta o fps.
  - **Pack `user`:** as 7 folhas enviadas pelo usuário (chama, círculo de relógio, pentagrama, estouro radial, raio, kana, colunas Matrix), convertidas para PNG 1024² com alpha. As colunas Matrix vinham como 4 tiras (4x1, que o Roblox não aceita) e foram rearranjadas em 2x2. O catálogo tem 152 assets e o campo novo `flipbook` ({layout, mode, fps}), repassado pelo `get_texture_catalog`.
  - **Correção:** a captura em t=0 saía vazia (avanço zero não atualizava as instâncias).
- **Arquivos:** frontend `emitter-layer.model.ts` (tipos, `flipbookFrame`, enums Roblox), `particle-engine-3d.ts`, `three-instanced-renderer.ts`, `canvas-diagnostics.ts`, `vfx-asset-library.service.ts`, `app.component.ts`, `exporters/*.ts`, `public/vfx-assets/user/**`, `catalog.json`; MCP `vfx-mcp-server.ts` (schema, enum de pack, retime), `rbxmx-exporter.ts`, `vfx-knowledge.ts` (tabela de flipbooks).
- **Contratos:** `LayerSchema` ganhou 4 campos opcionais com padrão (camadas antigas continuam válidas); `get_texture_catalog` aceita `pack: "user"` e devolve `flipbook` quando houver.
- **Testado:** `tsc` do frontend, build do MCP, `smoke-check`, teste do exportador; no lab, `oneshot` (relógio e chama), `loop` (raio) e `random` (kana e Matrix) animando na contact sheet; o `.rbxmx` com flipbook passou num parser XML. **Não testado no Studio:** os valores de token dos enums de flipbook (Layout 0–3, Mode 0–3) e os nomes das propriedades, que seguem a API pública mas não foram importados.
- **Pendências encontradas:** o `.rbxmx` do frontend ainda era o exportador antigo (sem formas, variação, PlayVfx e mapa de texturas). *Correção:* esta entrada dizia que ele escrevia `lib:` cru, mas o `app.component` já resolvia as texturas antes de exportar. Resolvido na entrada seguinte.

### 2026-12-02 · [claude] · Pack "gemini" na biblioteca + captura espera texturas
- **O quê:** 8 texturas novas geradas no Gemini web (2 folhas 2×2) entram como o pack `gemini` (145 assets no total):
  - **elétricas:** `light_pillar_glow_00` (flares), `electric_arc_cel_00` e `aura_flame_cel_00` (elements), `electric_ring_cel_00` (rings);
  - **gerais:** `impact_burst_cel_00` (impacts), `speed_lines_cel_00` (slashes), `dust_puff_cel_00` (smoke, RGB sombreado + alpha sólido), `glint_star_glow_00` (stars).

  O Form Elétrica agora usa 4 delas. **Correção:** a primeira captura depois de trocar uma textura `lib:` saía com a camada invisível, porque a textura carrega de forma assíncrona e a captura determinística não esperava. Agora a ponte chama `prepare()`, que espera o carregamento (timeout de 3 s), antes do burst.
- **Arquivos:** `roblox-vfx-frontend/public/vfx-assets/gemini/**`, `catalog.json`; `vfx-asset-library.service.ts` e `app.component.ts` (pack `gemini`); `three-instanced-renderer.ts` (`preloadLayerTextures`); `vfx-mcp-bridge.service.ts` (`SimTimelineHandler.prepare`); `viewport-3d.component.ts`; `vfx-mcp-server.ts` (enum de pack); `vfx-knowledge.ts` (contagem); `scripts/slice-gemini-sheet.sh` (novo: folha 2×2 → PNGs, com o prompt usado); `reference/video-ESIHuJgAnsM/form-eletrica-aura.layers.json`.
- **Contratos:** `get_texture_catalog` aceita `pack: "gemini"`. As mensagens WS não mudaram.
- **Testado:** build do MCP, `smoke-check`, `tsc` do frontend; `get_texture_catalog({pack:"gemini"})` lista os 8; contact sheet com as texturas novas logo após o recarregamento da página (antes da correção, saía sem elas); o script reproduz os PNGs byte a byte. **Não testado:** os PNGs no Roblox Studio (precisam ser enviados e cadastrados em `texture-asset-ids.json`).
- **Observação:** o `catalog.json` tem um campo `robloxAssetId` que o exportador não usa (ele usa `texture-asset-ids.json`). Vale unificar.

### 2026-12-02 · [claude] · VFX "Form Elétrica" recriado a partir de vídeo
- **O quê:** recriei no lab o efeito do Short https://www.youtube.com/shorts/ESIHuJgAnsM (a partir de 0:09): uma transformação elétrica com ativação (clarão branco, pilares de luz verticais, chuva de brilhos) seguida de aura contínua (contorno branco→violeta subindo, brilhos em estrela, fumaça índigo sutil para contraste no tema Dia). São 6 camadas, nota A, pico de 107 partículas, overdraw 58,7, clipping ≤ 0,3%.
- **Arquivos:** `reference/video-ESIHuJgAnsM/form-eletrica-aura.layers.json` (camadas, para recarregar com `set_vfx_layers`). O MP4 baixado fica na mesma pasta, mas está no `.gitignore` (`reference/**/*.mp4`). O export `exports-vfx/Form_Eletrica_Aura.rbxmx` não é versionado.
- **Contratos:** nenhum.
- **Testado:** contact sheet de 0 a 1,6 s (tema night), preview no tema day e `audit_vfx`. **Não testado:** no Roblox Studio. **Limitações:** no vídeo, a aura contorna a silhueta inteira, provavelmente com Highlight e emitters em vários membros; o lab só tem um emissor, então no Studio vale duplicar `Aura_Rim` nos braços e pernas e somar um `Highlight` azul. O brilho no olho não foi recriado. Todas as texturas são presets e saem genéricas até haver IDs no `texture-asset-ids.json`.

### 2026-12-02 · [claude] · Exportador .rbxmx: formas, variação, texturas e PlayVfx
- **O quê:** fecha as 4 limitações do export listadas na entrada anterior.
  1. **Variação:** `Speed` (0,8–1,2×) e `Lifetime` (0,85–1,15×) saem com as mesmas faixas aleatórias do `spawn()` do simulador.
  2. **Formas:** camadas com `shape` ≠ point vão para um Part `<Nome>_Shape` (invisível, sem massa, lado = 2 × shapeRadius) soldado ao raiz com `Weld`.
  3. **Texturas:** `lib:`, `custom:` e `preset:` são trocados por rbxassetid usando `roblox-vfx-mcp/texture-asset-ids.json` ou o novo parâmetro `textureAssetIds`; a resposta do export lista as camadas que caíram em textura genérica.
  4. **Disparo:** o `.rbxmx` traz o ModuleScript `PlayVfx` (`require(efeito.PlayVfx)(efeito)`); emitters só de burst saem com `Enabled = false`.
  O `design-rules` foi atualizado para descrever o novo export.
- **Arquivos:** `roblox-vfx-mcp/src/rbxmx-exporter.ts` (novo `generateRbxmx` com relatório; `generateRbxmxXml` mantido), `roblox-vfx-mcp/src/vfx-mcp-server.ts` (`export_rbxmx_file` + `loadTextureAssetMap`, env `VFX_TEXTURE_MAP`), `roblox-vfx-mcp/texture-asset-ids.json` (novo), `roblox-vfx-mcp/src/vfx-knowledge.ts`.
- **Contratos:** `export_rbxmx_file` ganhou o parâmetro opcional `textureAssetIds` e uma resposta mais longa (primeira linha igual à antiga). A estrutura do `.rbxmx` mudou: ModuleScript no raiz e Parts `_Shape` ao lado do Attachment.
- **Testado:** `npm run build`; `smoke-check.mjs` passou; teste direto do exportador (variação, Parts e tamanhos, Welds, `Enabled`, textura mapeada, sem mapa e rbxassetid direto) com XML validado por parser; export real pela MCP do efeito do lab. **Não testado:** importação no Roblox Studio (ver pendências).

### 2026-12-02 · [claude] · Resources design-rules e mobile-budgets reescritos
- **O quê:** `vfx://design-rules` e `vfx://roblox-mobile-budgets` foram reescritos para guiar uma IA do briefing até a exportação. Incluem o fluxo de ferramentas, a tabela de como cada parâmetro vira propriedade do ParticleEmitter no `.rbxmx`, os limites do schema, o timing em 4 fases, curvas de tamanho e transparência, a fórmula de alcance (speed/drag), paletas por elemento, as regras de nome que o `retheme_palette` usa, os erros comuns com correções, um checklist de exportação com script Luau de disparo, e o orçamento mobile por tipo de efeito, com exatamente os mesmos limites do `auditVfxLayers`. `vfx://archetypes` não mudou.
- **Arquivos:** `roblox-vfx-mcp/src/vfx-knowledge.ts` (só as constantes `DESIGN_RULES_DOC` e `MOBILE_BUDGETS_DOC`).
- **Contratos:** nenhum. As URIs e a lógica da auditoria não mudaram.
- **Limitações do export que os docs agora explicam** (são candidatas a melhoria no exportador): texturas `lib:`/`custom:` caem em textura genérica; `shapeRadius` não é exportado; speed e lifetime saem sem variação (mín = máx); o burst depende de script no Studio (`EmitCount`/`EmitDelay`).
- **Testado:** `npm run build` limpo; os 3 resources foram lidos via MCP e chegaram completos. **Não testado:** se uma IA seguindo os docs produz efeitos melhores; o snippet Luau não foi rodado no Studio. MCPs que já estavam abertos (ex.: Antigravity) só servem o texto novo depois de reiniciados.

### 2026-12-02 · [claude] · Captura determinística no simulador
- **O quê:** as capturas pedidas pela MCP esperavam em tempo real (`setTimeout`) enquanto o `requestAnimationFrame` avançava a simulação. O Chrome pausa o rAF quando a aba está oculta ou a janela coberta, então a simulação ficava em `simTime` 0 e as capturas saíam sem partículas. Agora a ponte dispara o burst e avança a simulação de forma síncrona, em passos de 1/60 s, até cada instante pedido, e só então captura. Se o timeline não estiver registrado, volta ao comportamento antigo.
- **Arquivos:** `roblox-vfx-frontend/src/app/core/engine/particle-engine-3d.ts` (novo `advance(seconds)`), `.../core/state/vfx-mcp-bridge.service.ts` (`SimTimelineHandler`, `registerTimelineHandler`, `runAtSimTime`; usados em CAPTURE_PREVIEW, CAPTURE_SEQUENCE e COMPARE_SNAPSHOT), `.../features/viewport-3d/viewport-3d.component.ts` (registra o timeline).
- **Contratos:** nenhum. As mensagens WS e as ferramentas MCP não mudaram; mudou só o momento da captura.
- **Testado:** `tsc --noEmit` limpo; `get_vfx_sequence` pela MCP (via hub, com o Antigravity conectado) mostrou as 4 camadas nascendo e morrendo nos tempos certos (0,06 / 0,2 / 0,4 / 0,7 s). **Não testado:** `get_vfx_preview` e `compare_vfx_snapshot` depois da mudança.
- **Efeito de teste:** "Explosão de Energia" (Flash_Core, Shock_Ring, Sparks, Smoke), escalado 1,4x, exportado em `exports-vfx/Teste_Explosao_Energia.rbxmx` (pasta não versionada).
