import { User } from 'lucide-react'
import { Layout } from '@/components/common/Layout'
import { TitleCard } from '@/components/common/title-card'
import { AccountForm } from '@/features/configuracoes/perfil/account-form'

export function Settings() {
  return (
    <Layout>
      <Layout.Main>
        <div className="flex flex-col w-full">
          <TitleCard title="Perfil" icon={User} description="Seus dados, sua foto e sua senha." />
          <AccountForm />
        </div>
      </Layout.Main>
    </Layout>
  )
}
