import { Cpu } from 'lucide-react';
import { Aviso } from '@/core/components/common/padrao';
import { Layout } from '@/components/common/Layout';
import { TitleCard } from '@/components/common/title-card';
import { AparelhosTodos } from '@/features/supervisorio/cameras/components/AparelhosTodos';
import { InstalacoesPc } from '@/features/supervisorio/cameras/components/InstalacoesPc';
import { useUserStore } from '@/store/useUserStore';

/** Configurações › Aparelhos: todos os Raspberry das câmeras, de todas as usinas (só administrador). */
export default function ConfiguracoesAparelhos() {
  const papel = useUserStore((s) => s.papel);
  return (
    <Layout>
      <Layout.Main>
        <div className="flex h-full w-full flex-col">
          <TitleCard
            title="Aparelhos das câmeras"
            icon={Cpu}
            description="Aparelhos das câmeras em todas as usinas"
          />
          {papel === 'admin' ? (
            <div className="flex flex-col gap-6 pb-8">
              <AparelhosTodos />
              <InstalacoesPc />
            </div>
          ) : (
            <Aviso tom="info" titulo="Só o administrador vê esta tela">
              Peça a um administrador se precisar atualizar ou reiniciar um aparelho.
            </Aviso>
          )}
        </div>
      </Layout.Main>
    </Layout>
  );
}
