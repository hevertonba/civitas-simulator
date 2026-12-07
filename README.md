# civitas-simulator
Simulador político multiplayer inspirado no sistema institucional brasileiro.

## Módulos jogáveis e migrações

O cadastro de personagem, carteira, Blue, UapApp, documentos, eleições e
atividade legislativa dependem do schema e das políticas RLS no Supabase. Antes
de aplicar SQL, confira o histórico de migrações do projeto e aplique apenas as
migrações ainda pendentes, em ordem de nome. Não reaplique a migração inicial
nem altere as configurações de conexão existentes.

Para habilitar os módulos de personagem e atividade, confira o histórico e
aplique, em ordem, as migrações pendentes:

1. `20261207160000_characters_social_and_wallet.sql`
2. `20261207170000_simulated_citizen_documents.sql`
3. `20261207180000_public_activity_and_uap_integrity.sql`
4. `20261207190000_authenticated_runtime_privileges.sql`
5. `20261207200000_simulation_clock_and_uap_profiles.sql`
6. `20261207210000_government_workflows_and_journal.sql`
7. `20261207211000_activate_current_draft_turn.sql`
8. `20261207212000_legislative_types_and_presidencies.sql`
9. `20261207220000_party_and_election_workflows.sql`
10. `20261207223000_presidential_government_workflows.sql`

Respeite também quaisquer pré-requisitos pendentes. Isso requer acesso
administrativo ao banco; a chave pública configurada no app não pode aplicar DDL.

O cadastro de conta usa Auth por e-mail. Após confirmar o e-mail, a pessoa cria
um personagem e consulta a CIN e o título eleitoral simulados em **Vida**.
Executivo, Legislativo e Judiciário têm áreas próprias; ações e proposições são
registradas na simulação conforme as permissões do personagem.

Os links de confirmação devem usar o domínio público, não o host temporário de
um deployment de preview. Em Vercel, configure `NEXT_PUBLIC_SITE_URL` como
`https://civitasbrasil.vercel.app`; no Supabase Auth, defina o mesmo **Site URL**
e permita `https://civitasbrasil.vercel.app/auth/callback` em **Redirect URLs**.

O calendário mantém turnos de quatro meses RPG, com prazo de 24 horas por
turno e três turnos por ano. A migração 2000 agenda a sincronização automática
por `pg_cron`; habilite essa extensão no Supabase se ela ainda não estiver
disponível. O relógio começa parado e só inicia quando a administração ativa o
calendário. As etapas dos pleitos cadastrados avançam conforme os turnos
definidos pela administração. A tela **Calendário** mostra turnos e pleitos,
sem presumir datas eleitorais históricas.

Os controles usam a permissão isolada `simulation_clock_admins`; nenhuma conta
é promovida a administradora geral automaticamente. Um administrador geral
existente pode conceder a permissão limitada usando
`grant_simulation_clock_admin(profile_id)`. Para configurar o primeiro acesso
limitado no SQL Editor do Supabase, confira o UUID do perfil e execute:

```sql
select id, display_name from public.profiles order by created_at;

insert into public.simulation_clock_admins (profile_id)
values ('<UUID_DO_PERFIL>');
```

O perfil UapApp e o número RP fictício são criados antes da primeira caixa de
entrada. Publicações e mensagens novas recebem horário RPG; registros antigos
sem esse campo continuam sem data RPG presumida.

Os painéis dos poderes usam as migrações `20261207210000` e `20261207212000`
para protocolar e assinar atos executivos, tramitar proposições, registrar
votos, processar vetos, protocolar processos simulados e publicar atos
concluídos no Diário Oficial do CIVITAS. Os tipos PL, PEC, PLP, PDL, PRC, PRS,
PER e tipos personalizados recebem numeração sequencial por Casa, tipo e ano
RPG (por exemplo, `PL 1/1990-CD`). PL/PLP seguem à Presidência; PEC exige dois
turnos em cada Casa e três quintos dos mandatos ativos simulados; PDL segue à
promulgação legislativa; PRC e PRS são promulgados na Casa de origem. O rito de
PER e tipos personalizados é selecionado no protocolo. As proposições antigas
continuam disponíveis com o rito anterior.

As presidências da Câmara e do Senado são cargos das instituições existentes,
eleitos internamente pelos membros ativos, com mandato de seis turnos (dois
anos RPG). A reeleição consecutiva para o mesmo cargo é bloqueada até a próxima
legislatura simulada. Para esta simulação, uma legislatura corresponde a doze
turnos (quatro anos RPG), contados desde o primeiro turno cadastrado. A
presidência organiza a pauta, encaminhando matérias à comissão e ao plenário.
Os votos da eleição interna ficam ocultos durante a votação; a apuração é
publicada ao encerramento. Todas as operações são RPCs transacionais com
validação de mandato e trilha em `simulation_logs`/`audit_logs`; clientes
autenticados não recebem escrita direta nessas tabelas.

A migração `20261207223000` habilita a nomeação e exoneração presidencial de
Ministros de Estado, com limite de vagas definido pelo cadastro do cargo,
verificação de personagem e idade na data RPG, histórico, auditoria e publicação
no Diário Oficial simulado. Ela também permite ao Presidente protocolar PL, PLP
ou PEC na Câmara, sem pular as etapas de deliberação. O sistema ainda não modela
direitos políticos individuais para elegibilidade ministerial, nem executa
automaticamente despesas ou saldos do Tesouro.

O motor inclui coeficientes graduais versionados por área. São parâmetros
abstratos de equilíbrio do jogo, não estimativas históricas ou econômicas:
cada decisão tem intensidade de 1 a 3 e o efeito total por indicador é limitado
a 0,25 ponto por turno. Os efeitos só atualizam indicadores que já tenham um
valor-base cadastrado; sem baseline, o evento fica registrado como
`awaiting_baseline`, sem criar ou presumir valores. Processos, atos e decisões
são ficcionais; o Diário Oficial do CIVITAS não tem validade jurídica e mantém
um link para o portal oficial em `in.gov.br`. PIB em valor absoluto e saldo do
Tesouro não recebem efeitos automáticos nesta versão: precisam de uma base e de
regras orçamentárias validadas antes de serem alterados.

Os documentos exibidos no jogo são identificadores fictícios e não têm validade
oficial. Os dados públicos do país só são apresentados quando cadastrados; o app
não estima indicadores ausentes. As chaves e políticas RLS existentes devem ser
preservadas.

A migração `20261207220000` adiciona o fluxo de organização partidária,
comissões provisórias, apoiamentos, registro civil/estatuto, filiações e revisão
de candidaturas pelo mandato eleitoral existente. Candidaturas e cédulas passam
a ser gravadas por RPCs transacionais; a cédula continua consultável apenas por
quem votou. As alterações preservam os registros existentes.

Os requisitos quantitativos para registro partidário não são pré-configurados:
o deferimento fica bloqueado até um administrador cadastrar os limites e a
fonte legal histórica por `configure_party_registration_rules`. Não configure
esses valores sem validar a legislação vigente em 1990. A Constituição original
de 1988 define, entre outros pontos, os direitos políticos (art. 14), partidos
(art. 17), composição do TSE (art. 119), eleições presidenciais (art. 77) e
mandatos (arts. 44, 46 e 82). A migração representa os sete assentos
constitucionais do TSE e corrige metadados de duração dos mandatos sem alterar
mandatos existentes.

Fonte constitucional original da Câmara dos Deputados:
<https://www2.camara.leg.br/legin/fed/consti/1988/constituicao-1988-5-outubro-1988-322142-publicacaooriginal-1-pl.html>.
O Código Eleitoral e a legislação partidária vigentes em 1990 ainda precisam
ser validados para completar calendário, convenções, apuração proporcional,
segundo turno, diplomação e posse; esses resultados não devem ser presumidos
pela aplicação.
