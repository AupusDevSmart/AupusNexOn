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
import { useState, useEffect } from 'react'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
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
        console.log('🎨 [ACCOUNT-FORM] Avatar URL original:', user.avatar_url);
        console.log('🎨 [ACCOUNT-FORM] Avatar URL completa:', url);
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

    const profileResult = await updateProfile(profileData)
    if (!profileResult.success) return

    // 3. Alterar senha se fornecida (validar que ambos campos têm valor)
    if (data.password && data.password.trim() && data.newPassword && data.newPassword.trim()) {
      const passwordResult = await changePassword({
        senhaAtual: data.password,
        novaSenha: data.newPassword,
      })

      if (passwordResult.success) {
        // Limpar campos de senha após sucesso
        form.setValue('password', '')
        form.setValue('newPassword', '')
        form.setValue('confirmPassword', '')
      }
    }
  }

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      const url = URL.createObjectURL(file)
      setPreviewUrl(url)
      setUploadedFile(file)
      //@ts-ignore
      form.setValue('image', e.target.files as FileList)
    }
  }

  const togglePasswordVisibility = (field: 'password' | 'newPassword' | 'confirmPassword') => {
    if (field === 'password') {
      setShowPassword(!showPassword)
    } else if (field === 'newPassword') {
      setShowNewPassword(!showNewPassword)
    } else {
      setShowConfirmPassword(!showConfirmPassword)
    }
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="w-full">
        <div className="flex flex-col gap-6">
          <div className="w-full">
            <Card>
              <CardHeader>
                <CardTitle>Perfil</CardTitle>
                <CardDescription>
                  Gerencie suas informações de perfil.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <FormField
                  control={form.control}
                  name='image'
                  render={() => (
                    <FormItem>
                      <FormLabel>Imagem de Perfil</FormLabel>
                      <FormControl>
                        <div className='flex flex-col items-center gap-4'>
                          <div className='relative w-32 h-32 rounded-full overflow-hidden bg-muted'>
                            {previewUrl ? (
                              <img
                                src={previewUrl}
                                alt="Preview"
                                className='w-full h-full object-cover'
                              />
                            ) : (
                              <div className='w-full h-full flex items-center justify-center'>
                                <User className='h-16 w-16 text-muted-foreground' />
                              </div>
                            )}
                          </div>
                          <div className='flex items-center'>
                            <label htmlFor='image-upload' className='cursor-pointer'>
                              <div className='flex items-center gap-2 px-4 py-2 rounded-sm bg-primary text-primary-foreground hover:bg-primary/90'>
                                <ImagePlus className='h-4 w-4' />
                                <span className='text-sm'>Alterar imagem</span>
                              </div>
                              <input
                                id='image-upload'
                                type='file'
                                accept='image/*'
                                className='hidden'
                                onChange={handleImageChange}
                              />
                            </label>
                          </div>
                        </div>
                      </FormControl>
                      <FormDescription>
                        A imagem deve ser no formato JPG, PNG ou GIF com tamanho máximo de 2MB.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-col lg:flex-row gap-6">
            <div className="w-full lg:w-1/2">
              <Card className="h-full">
                <CardHeader>
                  <CardTitle>Informações Pessoais</CardTitle>
                  <CardDescription>
                    Atualize suas informações pessoais.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name='name'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Nome</FormLabel>
                        <FormControl>
                          <Input placeholder='Seu nome' {...field} />
                        </FormControl>
                        <FormDescription>
                          Este é o nome que será exibido no seu perfil.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name='cpf'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>CPF / CNPJ</FormLabel>
                        <FormControl>
                          <CpfCnpjInput mostrarErro={false} {...field} />
                        </FormControl>
                        <FormDescription>
                          Seu CPF ou CNPJ será usado apenas para fins de identificação.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </CardContent>
              </Card>
            </div>

            <div className="w-full lg:w-1/2">
              <Card className="h-full">
                <CardHeader>
                  <CardTitle>Contato</CardTitle>
                  <CardDescription>
                    Atualize suas informações de contato.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name='email'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Email</FormLabel>
                        <FormControl>
                          <Input type="email" placeholder='seu.email@exemplo.com' {...field} />
                        </FormControl>
                        <FormDescription>
                          Este email será usado para comunicações importantes.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name='phone'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Telefone</FormLabel>
                        <FormControl>
                          <TelefoneInput mostrarErro={false} {...field} />
                        </FormControl>
                        <FormDescription>
                          Seu telefone para contato.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </CardContent>
              </Card>
            </div>
          </div>

          <div className="w-full">
            <Card className="h-full">
              <CardHeader>
                <CardTitle>Segurança</CardTitle>
                <CardDescription>
                  Altere sua senha para manter sua conta segura. Deixe em branco se não quiser alterar.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name='password'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Senha Atual</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Input
                            type={showPassword ? "text" : "password"}
                            autoComplete="new-password"
                            placeholder='••••••••'
                            {...field}
                          />
                          <button
                            type="button"
                            className="absolute right-3 top-1/2 transform -translate-y-1/2"
                            onClick={() => togglePasswordVisibility('password')}
                          >
                            {showPassword ? <EyeOff className="h-4 w-4 text-muted-foreground" /> : <Eye className="h-4 w-4 text-muted-foreground" />}
                          </button>
                        </div>
                      </FormControl>
                      <FormDescription>
                        Digite sua senha atual apenas se quiser alterá-la. Não é necessária para atualizar outras informações.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name='newPassword'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nova Senha</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Input
                            type={showNewPassword ? "text" : "password"}
                            autoComplete="new-password"
                            placeholder='••••••••'
                            {...field}
                          />
                          <button
                            type="button"
                            className="absolute right-3 top-1/2 transform -translate-y-1/2"
                            onClick={() => togglePasswordVisibility('newPassword')}
                          >
                            {showNewPassword ? <EyeOff className="h-4 w-4 text-muted-foreground" /> : <Eye className="h-4 w-4 text-muted-foreground" />}
                          </button>
                        </div>
                      </FormControl>
                      <FormDescription>
                        Digite uma nova senha com pelo menos 8 caracteres. Deixe em branco para manter a senha atual.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name='confirmPassword'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Confirmar Nova Senha</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Input
                            type={showConfirmPassword ? "text" : "password"}
                            autoComplete="new-password"
                            placeholder='••••••••'
                            {...field}
                          />
                          <button
                            type="button"
                            className="absolute right-3 top-1/2 transform -translate-y-1/2"
                            onClick={() => togglePasswordVisibility('confirmPassword')}
                          >
                            {showConfirmPassword ? <EyeOff className="h-4 w-4 text-muted-foreground" /> : <Eye className="h-4 w-4 text-muted-foreground" />}
                          </button>
                        </div>
                      </FormControl>
                      <FormDescription>
                        Confirme sua nova senha.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>
          </div>


          <Button
            type='submit'
            className="w-auto rounded-sm bg-card-foreground text-card"
            disabled={isUpdating || isChangingPassword || isUploadingImage}
          >
            {(isUpdating || isChangingPassword || isUploadingImage) ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Salvando...
              </>
            ) : (
              'Atualizar perfil'
            )}
          </Button>
        </div>
      </form>
    </Form>
  )
}