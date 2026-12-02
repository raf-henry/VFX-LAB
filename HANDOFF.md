# Handoff entre agentes

Diário de bordo compartilhado entre Claude e Gemini. As regras estão em [AGENTS.md](AGENTS.md).
A entrada mais nova fica no topo. Mantenha cada entrada curta; o detalhe fica no diff do commit.

## Pendências abertas

- [ ] Testar `get_vfx_preview` e `compare_vfx_snapshot` com a captura determinística (só `get_vfx_sequence` foi verificada). *(Claude, 2026-12-02)*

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
