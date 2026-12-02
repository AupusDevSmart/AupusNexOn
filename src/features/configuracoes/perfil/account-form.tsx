import { z } from 'zod'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Button } from '@/components/ui/button'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { ImagePlus, User, Eye, EyeOff, Loader2 } from 'lucide-react'
import { useState, useEffect, useRef } from 'react'

import { Painel } from '@/core/components/common/padrao'
import { ComDica } from '@/components/ui/com-dica'
import { useUserStore } from '@/store/useUserStore'
import { useUpdateProfile } from './hooks/useUpdateProfile'
import { getAvatarUrl } from '@/lib/getAvatarUrl'
import { CpfCnpjInput, TelefoneInput } from '@/components/ui/input-documento'
import { erroCpfCnpj, erroTelefone, normalizarTelefone, somenteDigitos } from '@/lib/documentos'

const profileFormSchema = z.object({
  name: z
    .string()
    .min(2, {
      message: 'Nome deve ter pelo menos 2 caracteres.',
    })
    .max(30, {
      message: 'Nome não deve ter mais que 30 caracteres.',
    }),
  cpf: z
    .string()
    .refine((v) => !!somenteDigitos(v), { message: 'Informe o CPF ou CNPJ.' })
    .refine((v) => !erroCpfCnpj(v), (v) => ({ message: erroCpfCnpj(v) ?? 'CPF/CNPJ inválido.' })),
  email: z
    .string()
    .email({
      message: 'Email inválido.',
    }),
  phone: z
    .string()
    .refine((v) => !!somenteDigitos(v), { message: 'Informe o telefone.' })
    .refine((v) => !erroTelefone(v), (v) => ({ message: erroTelefone(v) ?? 'Telefone inválido.' })),
  password: z
    .string()
    .optional(),
  newPassword: z
    .string()
    .optional(),
  confirmPassword: z
    .string()
    .optional(),
  image: z
    .instanceof(FileList)
    .refine(files => files.length === 0 || files.length === 1, {
      message: 'Por favor, selecione uma imagem.',
    })
    .transform(files => files.length > 0 ? files[0] : null)
    .optional(),
}).refine((data) => {
  // Se o usuário preencheu nova senha, senha atual é obrigatória
  if (data.newPassword && data.newPassword.trim() && !data.password) {
    return false;
  }
  return true;
}, {
  message: "Senha atual é obrigatória para alterar a senha",
  path: ["password"],
// NAO existe a regra inversa — informar a senha atual sozinha nao bloqueia o
// salvamento. Ela existia aqui e o efeito real era outro que o pretendido: o
// navegador autopreenche "senha atual" com a senha salva, e a tela passava a
// exigir uma senha nova de quem so queria trocar a foto. O `autoComplete` dos
// campos reduz o autopreenchimento, mas nao elimina em todo navegador, e
// travar o perfil inteiro e caro demais para o que a regra protegia.
//
// Sem ela nada quebra: o submit so chama changePassword com os DOIS campos
// preenchidos, entao uma senha atual solta e simplesmente ignorada.
}).refine((data) => {
  // Nova senha deve ter pelo menos 8 caracteres quando fornecida
  if (data.newPassword && data.newPassword.trim() && data.newPassword.length < 8) {
    return false;
  }
  return true;
}, {
  message: "Nova senha deve ter pelo menos 8 caracteres",
  path: ["newPassword"],
}).refine((data) => {
  // Confirmar senha é obrigatória quando nova senha é fornecida
  if (data.newPassword && data.newPassword.trim() && !data.confirmPassword) {
    return false;
  }
  return true;
}, {
  message: "Confirmação de senha é obrigatória",
  path: ["confirmPassword"],
}).refine((data) => {
  // Senhas devem corresponder quando ambas fornecidas
  if (data.newPassword && data.confirmPassword && data.newPassword !== data.confirmPassword) {
    return false;
  }
  return true;
}, {
  message: "As senhas não correspondem",
  path: ["confirmPassword"],
});

type ProfileFormValues = z.infer<typeof profileFormSchema>

export function AccountForm() {
  const { user } = useUserStore()
  const { updateProfile, changePassword, uploadProfileImage, isUpdating, isChangingPassword, isUploadingImage } = useUpdateProfile()

  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [uploadedFile, setUploadedFile] = useState<File | null>(null)

  // Valores padrão carregados do usuário logado
  const defaultValues: Partial<ProfileFormValues> = {
    name: user?.nome || '',
    cpf: user?.cpf_cnpj || '',
    email: user?.email || '',
    phone: user?.telefone || '',
  }

  const form = useForm<ProfileFormValues>({
    resolver: zodResolver(profileFormSchema) as unknown as import('react-hook-form').Resolver<ProfileFormValues>,
    defaultValues,
  })

  // Atualizar formulário quando usuário carregar
  useEffect(() => {
    if (user) {
      form.reset({
        name: user.nome || '',
        cpf: user.cpf_cnpj || '',
        email: user.email || '',
        phone: user.telefone || '',
      })

      // Carregar avatar existente do usuário usando a função utilitária
      if (user.avatar_url && !previewUrl) {
        const url = getAvatarUrl(user.avatar_url);
        if (url) {
          setPreviewUrl(url);
        }
      }
    }
  }, [user, form])

  async function onSubmit(data: ProfileFormValues) {
    if (!user?.id) return

    // 1. Upload de imagem primeiro (se houver)
    if (uploadedFile) {
      const uploadResult = await uploadProfileImage(uploadedFile)
      if (!uploadResult.success) {
        // Se o upload falhar, ainda continua com os outros dados
        console.error('Erro ao fazer upload da imagem:', uploadResult.error)
      } else {
        setUploadedFile(null)
        // Atualiza o preview com a nova URL retornada
        if (uploadResult.imageUrl) {
          const fullUrl = getAvatarUrl(uploadResult.imageUrl)
          if (fullUrl) {
            setPreviewUrl(fullUrl)
          }
        }
      }
    }

    // 2. Atualizar dados do perfil
    const profileData = {
      nome: data.name,
      cpfCnpj: somenteDigitos(data.cpf),
      email: data.email,
      telefone: normalizarTelefone(data.phone),
    }

    await updateProfile(profileData)
  }

  // Senha tem botão próprio: é outra chamada (changePassword), independente dos dados do perfil.
  async function trocarSenha() {
    const valido = await form.trigger(['password', 'newPassword', 'confirmPassword'])
    if (!valido) return
    const { password, newPassword } = form.getValues()
    if (!password?.trim()) {
      form.setError('password', { message: 'Informe a senha atual.' })
      return
    }
    if (!newPassword?.trim()) {
      form.setError('newPassword', { message: 'Informe a nova senha.' })
      return
    }
    const passwordResult = await changePassword({ senhaAtual: password, novaSenha: newPassword })
    if (passwordResult.success) {
      form.setValue('password', '')
      form.setValue('newPassword', '')
      form.setValue('confirmPassword', '')
    }
  }

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      const url = URL.createObjectURL(file)
      setPreviewUrl(url)
      setUploadedFile(file)
      // O schema guarda a FileList e transforma em File só na validação.
      form.setValue('image', e.target.files as unknown as ProfileFormValues['image'])
    }
  }

  const inputImagem = useRef<HTMLInputElement>(null)
  const salvando = isUpdating || isUploadingImage

  const togglePasswordVisibility = (field: 'password' | 'newPassword' | 'confirmPassword') => {
    if (field === 'password') {
      setShowPassword(!showPassword)
    } else if (field === 'newPassword') {
      setShowNewPassword(!showNewPassword)
    } else {
      setShowConfirmPassword(!showConfirmPassword)
    }
  }

  const campoSenha = (
    name: 'password' | 'newPassword' | 'confirmPassword',
    rotulo: string,
    visivel: boolean,
    descricao: string,
  ) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{rotulo}</FormLabel>
          <FormControl>
            <div className="relative">
              <Input
                type={visivel ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="••••••••"
                className="pr-10"
                {...field}
              />
              <ComDica dica={visivel ? 'Esconder senha' : 'Mostrar senha'}>
                <button
                  type="button"
                  aria-label={visivel ? 'Esconder senha' : 'Mostrar senha'}
                  className="absolute right-1 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={() => togglePasswordVisibility(name)}
                >
                  {visivel ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </ComDica>
            </div>
          </FormControl>
          <FormDescription>{descricao}</FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  )

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="w-full">
        <div className="flex flex-col gap-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <Painel titulo="Identidade" descricao="Foto, nome e documento." corpoClassName="space-y-4">
              <FormField
                control={form.control}
                name="image"
                render={() => (
                  <FormItem>
                    <FormLabel>Foto</FormLabel>
                    <FormControl>
                      <div className="flex items-center gap-4">
                        <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-full bg-muted">
                          {previewUrl ? (
                            <img src={previewUrl} alt="Sua foto" className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center">
                              <User className="h-10 w-10 text-muted-foreground" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 space-y-1">
                          <Button type="button" variant="outline" size="sm" onClick={() => inputImagem.current?.click()}>
                            <ImagePlus className="mr-2 h-4 w-4" />
                            Trocar foto
                          </Button>
                          <input
                            ref={inputImagem}
                            id="image-upload"
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={handleImageChange}
                          />
                          <FormDescription>JPG, PNG ou GIF, até 2 MB.</FormDescription>
                        </div>
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nome</FormLabel>
                    <FormControl>
                      <Input placeholder="Seu nome" {...field} />
                    </FormControl>
                    <FormDescription>Aparece no menu e nos registros que você fizer.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="cpf"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>CPF / CNPJ</FormLabel>
                    <FormControl>
                      <CpfCnpjInput mostrarErro={false} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </Painel>

            <Painel titulo="Contato" descricao="Por onde o NexON fala com você." corpoClassName="space-y-4">
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>E-mail</FormLabel>
                    <FormControl>
                      <Input type="email" placeholder="seu.email@exemplo.com" {...field} />
                    </FormControl>
                    <FormDescription>Usado para entrar e para avisos importantes.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="phone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Telefone</FormLabel>
                    <FormControl>
                      <TelefoneInput mostrarErro={false} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </Painel>
          </div>

          <div className="flex justify-end">
            <Button type="submit" className="w-full sm:w-auto" disabled={salvando}>
              {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {salvando ? 'Salvando...' : 'Salvar'}
            </Button>
          </div>

          <Painel
            titulo="Senha"
            descricao="Para trocar, informe a senha atual e a nova duas vezes."
            corpoClassName="space-y-4"
          >
            <div className="grid gap-4 lg:grid-cols-3">
              {campoSenha('password', 'Senha atual', showPassword, 'A que você usa hoje para entrar.')}
              {campoSenha('newPassword', 'Nova senha', showNewPassword, 'Pelo menos 8 caracteres.')}
              {campoSenha('confirmPassword', 'Confirmar nova senha', showConfirmPassword, 'Repita a nova senha.')}
            </div>
            <div className="flex justify-end">
              <Button type="button" variant="outline" className="w-full sm:w-auto" disabled={isChangingPassword} onClick={trocarSenha}>
                {isChangingPassword && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {isChangingPassword ? 'Trocando...' : 'Trocar senha'}
              </Button>
            </div>
          </Painel>
        </div>
      </form>
    </Form>
  )
}
