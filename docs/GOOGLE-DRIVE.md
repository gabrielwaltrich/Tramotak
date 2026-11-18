# Google Drive no Tramotak

Com o Drive conectado você pode:

- **guardar o backup** dos seus dados (progresso, anotações, flashcards…) na pasta “Tramotak Backups” do seu Drive;
- **assistir a cursos que estão no Drive**, sem baixar tudo: o vídeo toca direto da nuvem e você pode pular para qualquer ponto.

O Tramotak não tem servidor: ele fala direto com o Google usando **o seu próprio projeto** no Google Cloud. Isso é grátis
e leva uns 10 minutos, uma vez só.

## 1. Criar as credenciais (uma vez)

1. Entre em <https://console.cloud.google.com/> e crie um projeto (ex.: “Tramotak”).
2. **APIs e serviços → Biblioteca** → procure **Google Drive API** → **Ativar**.
3. **APIs e serviços → Tela de permissão OAuth**:
   - Tipo de usuário: **Externo**. Preencha o nome (“Tramotak”) e o seu e-mail.
   - Em **Escopos**, adicione `.../auth/drive.readonly` e `.../auth/drive.file`.
   - Em **Público-alvo**, deixe o app em **Em produção** (botão “Publicar app”). Não precisa passar por verificação para uso
     pessoal: o Google só mostra um aviso de “app não verificado” na hora de autorizar (**Avançado → Acessar Tramotak**).
     Se deixar em “Em teste”, o Google **derruba a conexão a cada 7 dias**.
4. **APIs e serviços → Credenciais → Criar credenciais → ID do cliente OAuth** → tipo **App para computador**.
5. Copie o **ID do cliente** (termina em `.apps.googleusercontent.com`) e a **chave secreta do cliente**.

## 2. Conectar no Tramotak

**Configurações → Google Drive**: cole o Client ID e o segredo, **Salvar credenciais** e **Conectar ao Google Drive**. O
navegador abre, você autoriza e volta. As credenciais e o token ficam cifrados no cofre de senhas do seu sistema.

## 3. Backup no Drive

Marque **Backup automático no Google Drive**. Sai um backup por dia e um ao fechar o app (se algo mudou); ficam os 7 mais
recentes. Para voltar a um deles: **Restaurar** (o app mostra o conteúdo antes e guarda uma cópia do estado atual).

Em outro computador: instale o Tramotak, conecte a mesma conta e restaure o backup mais recente.

## 4. Cursos que estão no Drive

**Cursos → Importar curso → Do Google Drive**: navegue por *Meu Drive* ou *Compartilhados comigo*, entre na pasta do curso e
use **Usar esta pasta**. A estrutura (módulos, aulas, legendas, anexos) é lida como numa pasta do computador.

- Vídeos tocam em *streaming*. PDFs, legendas e anexos são baixados na primeira vez que você abre (**Apagar cópias locais**
  em Configurações libera o espaço).
- **Revalidar pasta** acha aulas novas do Drive sem perder o progresso.
- Documentos, planilhas e apresentações do Google (Docs/Sheets/Slides) não são importados: só arquivos comuns.

### Limites conhecidos

- Precisa de internet para assistir (o progresso e as anotações ficam no computador e funcionam sempre).
- A **janela flutuante** ainda não toca vídeos do Drive.
- **Converter** vídeo incompatível não funciona no Drive; a verificação de compatibilidade é pulada (o player avisa se não tocar).
- O Google pode limitar temporariamente o download de arquivos muito acessados (“cota excedida”); tente mais tarde.
- Se você mover ou apagar a pasta no Drive, use **Revalidar pasta**.

## Segurança

- O Tramotak só **lê** os seus cursos (`drive.readonly`) e só **grava** os arquivos que ele mesmo cria (`drive.file`).
- Para revogar o acesso: **Desconectar** em Configurações, ou <https://myaccount.google.com/permissions>.
