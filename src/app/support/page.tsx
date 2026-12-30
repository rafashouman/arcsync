import PublicInfoLayout from '@/src/components/PublicInfoLayout';
export default function SupportPage() {
  return <PublicInfoLayout title="Suporte">
    <p>Em caso de falha, consulte o monitoramento e o histórico do post. Se o resultado estiver incerto, confira a conta social antes de criar outra publicação.</p>
    <p>Para atendimento, envie ao contato abaixo a rede, o nome do workspace, o horário e a mensagem apresentada. Não envie senhas, tokens ou chaves de acesso.</p>
    <p>Autorizações expiradas podem ser renovadas ou reconectadas em Configurações → Contas sociais.</p>
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Instalar o Arcsync como aplicativo</h2>
      <ul className="list-disc space-y-2 pl-6">
        <li><strong>Computador e Android:</strong> no Chrome ou no Edge, use o botão de instalar no topo do Arcsync ou a opção de instalar no menu do navegador.</li>
        <li><strong>iPhone e iPad:</strong> no Safari, toque em Compartilhar e depois em Adicionar à Tela de Início.</li>
      </ul>
      <p>O aplicativo abre em janela própria e usa a mesma conta. Os posts agendados saem pelo servidor, mesmo com o computador ou o celular desligado. Para usar o Arcsync é preciso ter internet.</p>
    </section>
  </PublicInfoLayout>;
}
