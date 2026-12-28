# Acervo de pesquisas, referências e reconhecimentos

A página `/references/` usa o tema do site, um globo pixelado interativo e uma lista de registros com busca e filtros. O globo mostra a localização da **fonte ou organização publicadora**, registrada com evidência. Uma referência sem localização confirmada continua no acervo, em “Unmapped”. A página permanece legível sem JavaScript.

O acervo inicial tem oito registros: cinco CVEs já citados no About, uma indicação na PortSwigger, um reconhecimento registrado no perfil da Intigriti e uma citação independente no Medium. A indicação da PortSwigger é identificada como indicação da comunidade, sem afirmar que ganhou o Top 10. Este é o ponto de partida do acervo, não uma varredura histórica completa.

## Onde salvar os resultados

Use o próprio repositório `phor3nsic/phor3nsic.github.io`. O arquivo `_data/references.json` é a fonte única. O Jekyll gera tanto os cards quanto `assets/data/references.json` a partir dele; não edite a cópia gerada. Não é necessário banco de dados.

Cada entrada usa estes campos. Este é um exemplo de formato; não publique como uma referência real:

```json
{
  "entries": [
    {
      "id": "identificador-estavel-da-referencia",
      "title": "Título da publicação",
      "category": "mention",
      "publisher": "Nome da fonte",
      "url": "https://example.org/publicacao",
      "published_on": null,
      "verified_on": "2026-12-28",
      "summary": "Breve descrição factual da referência e da sua relação com a pesquisa.",
      "evidence_url": "https://example.org/publicacao",
      "tags": ["Research citation"],
      "location": null
    }
  ]
}
```

- `category`: `cve`, `recognition`, `mention` ou `research`.
- `id`: identificador estável, em minúsculas, com hífens. Preserve-o nas atualizações.
- `published_on`: data real da publicação em `YYYY-MM-DD`, ou `null` se desconhecida.
- `verified_on`: data em que a fonte e a atribuição foram conferidas. Use a data da execução real.
- `evidence_url`: página pública que sustenta a atribuição ou o reconhecimento. Pode ser a própria fonte.
- `location`: `null` quando desconhecida. Quando confirmada, use `{ "country_code": "GB", "country": "United Kingdom", "label": "PortSwigger · Knutsford", "lat": 53.3, "lon": -2.37, "source_url": "https://portswigger.net/about/contact" }`. A localização é da fonte, sem inferir localização por idioma, domínio ou pelo alvo da pesquisa.

Os textos da interface e dos registros seguem o inglês já utilizado no site.

## Importação local

O importador usa somente Python 3 e preserva registros existentes:

```sh
python3 scripts/references.py validate
python3 scripts/references.py import /caminho/resultado-semanal.json --dry-run
python3 scripts/references.py import /caminho/resultado-semanal.json
```

O lote pode ser um objeto com `entries` ou um array de entradas. A importação valida o lote inteiro antes de gravar, atualiza registros por ID e evita duplicatas da mesma URL dentro de uma categoria. Quando uma URL já conhecida chega com outro ID, o ID existente é preservado. Uma nova verificação pode atualizar o registro; repetir o mesmo lote não gera mudanças. Campos desconhecidos e dados inválidos interrompem a importação.

Depois da importação, envie o arquivo `_data/references.json` ao GitHub no fluxo habitual de commit e push. O site é atualizado pelo GitHub Pages.

## Recebimento automático pelo GitHub

O workflow `.github/workflows/references.yml` oferece duas entradas:

1. **GitHub → Actions → References archive → Run workflow**: cole o JSON no campo `entries`.
2. Um agente com acesso autenticado ao GitHub envia o evento `references-found`, com `client_payload.entries` contendo o lote.

Exemplo em um ambiente com GitHub CLI já autenticado e permissão de escrita no repositório:

```sh
python3 - /caminho/resultado-semanal.json > /tmp/references-dispatch.json <<'PY'
import json, sys
from pathlib import Path
batch = json.loads(Path(sys.argv[1]).read_text())
entries = batch['entries'] if isinstance(batch, dict) else batch
print(json.dumps({'event_type': 'references-found', 'client_payload': {'entries': entries}}))
PY
gh api --method POST repos/phor3nsic/phor3nsic.github.io/dispatches --input /tmp/references-dispatch.json
```

O workflow valida os dados, importa o lote, cria um commit apenas se houver alterações e solicita um rebuild do GitHub Pages. Ele precisa estar na branch padrão e o Actions precisa estar habilitado. A branch deve permitir esse push automatizado. A configuração de publicação esperada é **Deploy from a branch**, da branch padrão e diretório `/`, como neste site Jekyll. Se a publicação for migrada para um workflow próprio, adapte a etapa final para disparar esse deploy.

O workflow usa `GITHUB_TOKEN` com `contents: write` e `pages: write`. A chamada explícita de rebuild existe porque commits feitos por esse token não acionam sozinhos um build do Pages. Referências oficiais: [eventos externos](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#repository_dispatch), [comportamento do token](https://docs.github.com/en/actions/concepts/security/github_token) e [solicitação de build](https://docs.github.com/en/rest/pages/pages#request-a-github-pages-build).

Para enviar o evento, o agente externo usa sua própria autenticação, limitada a este repositório. Não coloque tokens em arquivos do site ou no prompt da tarefa. Lotes grandes podem ser importados localmente e enviados por commit, evitando os limites de payload do GitHub.

## Conectar à varredura semanal existente

O prompt pronto está em [`weekly-reference-scan.md`](weekly-reference-scan.md). Adicione essas instruções à tarefa que já faz a pesquisa; mantenha o agendamento atual.

Uma tarefa do ChatGPT que apenas pesquisa e entrega texto pode gerar o JSON, mas não ganha acesso de escrita ao GitHub por este código. A publicação totalmente automática depende de o ambiente dessa tarefa conseguir enviar o evento autenticado ou executar o importador e o push. Sem essa capacidade, use o JSON retornado na entrada manual do workflow. Esta implementação prepara o recebimento; não modifica nem cria uma tarefa agendada.

## Desenvolvimento

```sh
python3 -m unittest discover -s scripts -p 'test_*.py'
jekyll build
jekyll serve
```

O globo usa Canvas 2D sem biblioteca externa, com rotação por arraste ou setas do teclado, zoom, pausa e seleção de fontes. A animação respeita redução de movimento e pausa fora da tela. Os pontos terrestres ficam em `assets/data/globe-land.json`, derivados do mapa de terras 1:110m da [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/), de domínio público. O campo `source` nesse JSON identifica o arquivo original.
