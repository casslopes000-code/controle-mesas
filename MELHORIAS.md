# Como publicar as melhorias

1. Faça um backup do banco antes:  pg_dump "SUA_URL_DO_BANCO" > backup.sql
2. No Render, em Environment, crie CODIGO_CADASTRO com um código secreto seu.
3. Suba estes arquivos no GitHub, mantendo as pastas. Se o Render publica
   automaticamente a partir da main, o envio para a main já vai para o ar.
4. Abra o site e use "Cadastrar nova empresa" com o código. A PRIMEIRA empresa
   cadastrada recebe as mesas, produtos e vendas que já existiam.
5. Na aba Produtos, use "Editar" para informar o estoque de cada produto antigo.

O banco é atualizado sozinho quando o servidor inicia (banco/migracao.sql).
Versões antigas do site não funcionam com o servidor novo, porque agora há login.
