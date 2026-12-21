import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PlantasService } from '@/services/plantas.services';
import { toast } from '@/hooks/use-toast';
import { formatApiError } from '@/utils/api-error';
import { PontosDeteccao } from './PontosDeteccao';

/** De onde vem a falta de energia de cada instalação (TON e inversores). Vale para todas as notificações. */
export function DeteccaoDialog({ aberto, onFechar }: { aberto: boolean; onFechar: () => void }) {
  const [plantas, setPlantas] = useState<{ id: string; nome: string }[]>([]);
  const [planta, setPlanta] = useState('');

  useEffect(() => {
    if (!aberto || plantas.length) return;
    PlantasService.getAllPlantas({ limit: 100 })
      .then((r) => setPlantas((r.data || []).map((p) => ({ id: String(p.id).trim(), nome: p.nome }))))
      .catch((e) => toast({ title: 'Plantas não carregadas', description: formatApiError(e), variant: 'destructive' }));
  }, [aberto, plantas.length]);

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Detecção de falta de energia</DialogTitle>
          <DialogDescription>
            Em cada instalação: a entrada da TON ligada no relé de subtensão (27) e os inversores que medem a tensão. Vale para todas as notificações.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="deteccao-planta">Planta</Label>
          <Select value={planta} onValueChange={setPlanta}>
            <SelectTrigger id="deteccao-planta">
              <SelectValue placeholder="Escolha a planta" />
            </SelectTrigger>
            <SelectContent>
              {plantas.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {planta && <PontosDeteccao plantaIds={[planta]} somenteLeitura={false} />}
      </DialogContent>
    </Dialog>
  );
}
