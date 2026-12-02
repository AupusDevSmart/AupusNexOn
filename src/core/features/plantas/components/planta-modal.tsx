// src/features/plantas/components/planta-modal.tsx
import React, { useState } from 'react';
import { BaseModal } from '@/core/components/common/base-modal/BaseModal';
import { Button } from '@/core/components/ui/button';
import { Factory, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ModalMode } from '../types';
import { plantasFormFields } from '../config/form-config';
import { useHttpClient } from '@/core/context/hooks';
import { CNPJUtils } from '@/core/components/ui/cnpj-input';
import { ConfirmarExclusao } from '@/core/features/sincronizacao/ConfirmarExclusao';

interface PlantaModalProps {
  isOpen: boolean;
  mode: ModalMode;
  planta: any | null;
  onClose: () => void;
  onSuccess: () => void;
  proprietarioIdDefault?: string;
}

// Helper: Transformar dados do formulário para API
const transformFormDataToAPI = (data: any) => {

  // Validar CNPJ
  const cnpjFormatted = CNPJUtils.mask(data.cnpj || '');
  const cnpjClean = CNPJUtils.unmask(data.cnpj || '');

  // Validar endereço
  const endereco = data.endereco || {};

  const transformedData: any = {
    nome: (data.nome || '').trim(),
    cnpj: cnpjFormatted, // Enviar formatado como a API espera
    proprietarioId: data.proprietarioId,
    horarioFuncionamento: (data.horarioFuncionamento || '').trim(),
    localizacao: (data.localizacao || '').trim(),
    endereco: {
      logradouro: (endereco.logradouro || '').trim(),
      bairro: (endereco.bairro || '').trim(),
      cidade: (endereco.cidade || '').trim(),
      uf: (endereco.uf || '').trim(),
      cep: (endereco.cep || '').trim(),
    }
  };

  // Adicionar numero_uc se houver valor
  if (data.numeroUc && data.numeroUc.trim() !== '') {
    transformedData.numero_uc = data.numeroUc.trim();
  }

  return transformedData;
};

export function PlantaModal({
  isOpen,
  mode,
  planta,
  onClose,
  onSuccess,
  proprietarioIdDefault
}: PlantaModalProps) {
  const httpClient = useHttpClient();
  const isViewMode = mode === 'view';
  const isEditMode = mode === 'edit';
  const isCreateMode = mode === 'create';

  // Retorno de salvar/excluir vai por toast (NEXON-168).
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (data: any) => {

    setIsSubmitting(true);

    try {
      let resultado;

      // Transformar dados antes de enviar
      const transformedData = transformFormDataToAPI(data);

      if (isCreateMode) {
        const response = await httpClient.post('/plantas', transformedData);
        resultado = response.data;
        toast.success('Planta cadastrada', { description: resultado?.nome });
      } else if (isEditMode && planta) {
        const response = await httpClient.put(`/plantas/${planta.id}`, transformedData);
        resultado = response.data;
        toast.success('Planta salva', { description: resultado?.nome });
      }

      onSuccess();
      onClose();

    } catch (error: any) {
      console.error('❌ Erro no handleSubmit:', error);
      // Pegar a mensagem de erro da resposta da API se disponível
      const errorMessage = error?.response?.data?.error?.message ||
                          error?.response?.data?.message ||
                          error?.message ||
                          'Erro desconhecido ao salvar planta';
      toast.error('Não foi possível salvar a planta', { description: errorMessage });
    } finally {
      setIsSubmitting(false);
    }
  };

  // `confirmarCompartilhado`: o diálogo mostrou o que é compartilhado com o Service e a pessoa
  // digitou o nome (a API recusa sem ele, 409; 10/11/2026)
  const handleDeleteConfirm = async (confirmarCompartilhado: boolean) => {
    if (!planta) return;

    setIsDeleting(true);

    try {
      await httpClient.delete(`/plantas/${planta.id.trim()}`, {
        params: confirmarCompartilhado ? { confirmarCompartilhado: true } : undefined,
      });
      toast.success('Planta excluída', { description: planta.nome });
      setShowDeleteDialog(false);
      onSuccess();
      onClose();
    } catch (error: any) {
      console.error('❌ Erro ao deletar planta:', error);
      // Pegar a mensagem de erro da resposta da API se disponível
      const errorMessage = error?.response?.data?.error?.message ||
                          error?.response?.data?.message ||
                          error?.message ||
                          'Erro ao deletar planta';
      toast.error('Não foi possível excluir a planta', { description: errorMessage });
      setShowDeleteDialog(false);
    } finally {
      setIsDeleting(false);
    }
  };

  const getModalTitle = () => {
    const titles = {
      create: 'Nova planta',
      edit: 'Editar planta',
      view: 'Planta'
    };
    return titles[mode as keyof typeof titles];
  };

  const getModalIcon = () => {
    return <Factory className="h-5 w-5 text-primary" />;
  };

  const formGroups = [
    {
      key: 'informacoes_basicas',
      title: 'Informações básicas',
      fields: ['nome', 'numeroUc', 'cnpj', 'proprietarioId']
    },
    {
      key: 'operacional',
      title: 'Operação',
      fields: ['horarioFuncionamento', 'localizacao']
    },
    {
      key: 'endereco',
      title: 'Endereço',
      fields: ['endereco']
    }
    // {
    //   key: 'gestao',
    //   title: 'Gestão',
    //   fields: ['gestaoEquipamentos']
    // }
  ];

  // Preparar entidade para o modal
  const entityForModal = isCreateMode
    ? {
        id: null,
        proprietarioId: proprietarioIdDefault || null
      }
    : planta;

  return (
    <BaseModal
      isOpen={isOpen}
      mode={mode}
      entity={entityForModal as any}
      title={getModalTitle()}
      icon={getModalIcon()}
      formFields={plantasFormFields}
      groups={formGroups}
      onClose={onClose}
      onSubmit={handleSubmit}
      width="w-[95vw] sm:w-[600px] lg:w-[700px]"
      loading={isSubmitting}
      loadingText={isCreateMode ? "Cadastrando planta..." : "Salvando alterações..."}
      closeOnBackdropClick={!isSubmitting && !isDeleting}
      closeOnEscape={!isDeleting}
      submitButtonText={isCreateMode ? "Cadastrar planta" : "Salvar"}
    >
      {/* BOTÃO DE DELETAR - Apenas no modo de edição */}
      {isEditMode && planta && (
        <div className="mt-6 pt-4 border-t border-border">
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => setShowDeleteDialog(true)}
            disabled={isDeleting}
            className="w-full sm:w-auto"
          >
            <Trash2 className="h-4 w-4 mr-2" />
            {isDeleting ? 'Excluindo...' : 'Excluir planta'}
          </Button>
        </div>
      )}

      {/* A confirmação confere o que é compartilhado com o Service antes (10/11/2026) */}
      {planta && (
        <ConfirmarExclusao
          aberto={showDeleteDialog}
          onAbertoChange={setShowDeleteDialog}
          recurso="plantas"
          id={planta.id}
          nome={planta.nome}
          oQueSai="a planta, as instalações e os equipamentos dela"
          excluindo={isDeleting}
          onConfirmar={handleDeleteConfirm}
        />
      )}
    </BaseModal>
  );
}