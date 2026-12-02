import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import { loginSchema, LoginFormData } from '../../schemas/login.schema';
import { useLogin } from '../../hooks/useLogin';
import type { LoginDto } from '@/types/dtos/auth-dto';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useAnimate } from 'motion/react';
import { CASCATA, CASCATA_INTERNA, EASE_OUT, ITEM, SHAKE, prefereMenosMovimento } from '../animacao';
import { BOTAO_PRINCIPAL, CAMPO, LINK_DISCRETO, ROTULO } from '../estilo';

interface LoginFormProps {
  redirectTo?: string;
}

/**
 * Componente de formulário de login
 * Inclui validação com Zod, feedback de erros e toggle de senha
 */
export function LoginForm({ redirectTo = '/dashboard' }: LoginFormProps) {
  const { login, isLoading, error, falhas } = useLogin();
  const [showPassword, setShowPassword] = useState(false);
  const [escopo, animar] = useAnimate<HTMLFormElement>();
  const [invalidos, setInvalidos] = useState(0);

  // Shake de 200 ms a cada falha (servidor ou validação), mesmo repetida.
  // Imperativo para não cortar a cascata de entrada dos campos.
  useEffect(() => {
    if (falhas + invalidos === 0 || !escopo.current || prefereMenosMovimento()) return;
    void animar(escopo.current, { x: SHAKE.x }, SHAKE.transition);
  }, [falhas, invalidos, animar, escopo]);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      senha: '',
    },
  });

  const onSubmit = async (data: LoginFormData) => {
    if (isLoading) return;
    await login(data as LoginDto, redirectTo);
  };

  return (
    <motion.div
      variants={CASCATA}
      initial="oculto"
      animate="visivel"
      className="flex w-full max-w-sm flex-col space-y-6"
    >
      <motion.div variants={ITEM} className="space-y-1">
        <h2 className="text-xl font-semibold text-white">Faça login na sua conta</h2>
        <p className="text-sm text-white/60">Entre com seu e-mail e senha para logar</p>
      </motion.div>

      <motion.form
        onSubmit={handleSubmit(onSubmit, () => setInvalidos((n) => n + 1))}
        ref={escopo}
        variants={CASCATA_INTERNA}
        aria-busy={isLoading}
        className="grid gap-4"
        noValidate
      >
        {/* Alerta de erro global: abre a altura em vez de empurrar o form num salto. */}
        <AnimatePresence initial={false}>
          {error && (
            <motion.div
              key="erro"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="overflow-hidden"
            >
              <Alert variant="destructive" role="alert">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            </motion.div>
          )}
        </AnimatePresence>

        <motion.div variants={ITEM} className="space-y-2">
          <Label htmlFor="email" className={ROTULO}>E-mail</Label>
          <Input
            id="email"
            type="email"
            placeholder="voce@empresa.com.br"
            autoComplete="email"
            readOnly={isLoading}
            {...register('email')}
            className={`${CAMPO} ${errors.email ? 'border-destructive' : ''}`}
          />
          {errors.email && (
            <p className="text-sm text-destructive">{errors.email.message}</p>
          )}
        </motion.div>

        <motion.div variants={ITEM} className="space-y-2">
          <Label htmlFor="senha" className={ROTULO}>Senha</Label>
          <div className="relative">
            <Input
              id="senha"
              type={showPassword ? 'text' : 'password'}
              placeholder="••••••••"
              autoComplete="current-password"
              readOnly={isLoading}
              {...register('senha')}
              className={`${CAMPO} pr-10 ${errors.senha ? 'border-destructive' : ''}`}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute inset-y-0 right-3 flex items-center text-white/50 hover:text-white"
              tabIndex={-1}
              aria-label={showPassword ? 'Esconder senha' : 'Mostrar senha'}
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {errors.senha && (
            <p className="text-sm text-destructive">{errors.senha.message}</p>
          )}
        </motion.div>

        {/* Sem `disabled` (cairia para 50% de opacidade): o botão mantém cor e
            tamanho e só troca o rótulo pelo spinner, em cross-fade. */}
        <motion.div variants={ITEM}>
          <Button
            type="submit"
            className={`${BOTAO_PRINCIPAL} grid place-items-center ${isLoading ? 'cursor-wait' : ''}`}
            aria-disabled={isLoading}
          >
            <span
              className={`col-start-1 row-start-1 transition-opacity duration-150 ease-out motion-reduce:transition-none ${isLoading ? 'opacity-0' : 'opacity-100'}`}
            >
              Entrar
            </span>
            <span
              aria-hidden={!isLoading}
              className={`col-start-1 row-start-1 flex items-center gap-2 transition-opacity duration-150 ease-out motion-reduce:transition-none ${isLoading ? 'opacity-100' : 'opacity-0'}`}
            >
              <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
              Entrando
            </span>
          </Button>
        </motion.div>

        <motion.div variants={ITEM} className="text-center">
          <Link to="/esqueci-senha" className={LINK_DISCRETO}>
            Esqueceu sua senha?
          </Link>
        </motion.div>
      </motion.form>
    </motion.div>
  );
}
