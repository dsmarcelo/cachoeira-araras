'use client'
import { Button } from '@/components/ui/button'
import React from 'react'
import { useRouter } from 'next/navigation'
import { toast } from '@/components/ui/use-toast'
import { motion } from 'framer-motion'
import DeleteVoucherCookieBtn from './delete-voucher-cookie-btn'
import { RefreshCcw } from 'lucide-react'
import type { useSavedVoucher } from '@/hooks/use-saved-voucher'
import { getVoucherLookupErrorMessage } from '@/hooks/use-vouchers'

type SavedVoucher = ReturnType<typeof useSavedVoucher>

/** Shows a pending or paid voucher. `refresh` checks the payment before opening it. */
export default function VoucherCreatedCard({ voucher, refresh }: {
  voucher: Extract<NonNullable<SavedVoucher['voucher']>, { type: 'pending' | 'paid' }>
  refresh: SavedVoucher['refresh']
}) {
  const router = useRouter()

  async function checkPaymentStatus() {
    try {
      const result = await refresh()

      if (result?.type === "paid") {
        location.href = result.url;
        return;
      }
      if (result?.type !== "pending") return;

      if (result.syncWarning) {
        toast({ title: "Atualização indisponível", description: result.syncWarning });
        return;
      }
      router.push(result.url);
    } catch (error) {
      toast({ title: "Não foi possível atualizar o pagamento", description: getVoucherLookupErrorMessage(error) });
    }
  }

  function AlreadyPayedButton() {
    return (
      <div className="flex flex-col gap-4 text-center text-lg">
        Ja finalizou o pagamento? Clique no botão abaixo para atualizar a pagina
        <Button className="w-full h-16 text-xl rounded-xl" onClick={() => location.reload()}>
          <RefreshCcw className='mr-2 h-4 w-4' />
          Atualizar página
        </Button>
      </div>
    )
  }

  return (
    <motion.div
      className='p-4'
      initial={{ opacity: 0, x: 20 }}
      whileInView={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.3 }}
    >
      <div className='flex flex-col gap-6'>
        {voucher.type === 'paid' ? (
          <div className='p-4'>
            <p className='text-green-100 font-medium text-xl mb-4'>Já recebemos seu pagamento, clique no botão abaixo para visualizar o voucher:</p>
            <Button className='bg-positive-green h-14 text-xl w-full' onClick={() => window.open(voucher.url)}>Visualizar voucher</Button>
          </div>) : (
          <div className='flex flex-col gap-6'>
            <div className='w-12'><DeleteVoucherCookieBtn code={voucher.code} label='Voltar' refresh={true} message='Se você já pagou e ainda não está vendo o botão para visualizar o voucher, atualize a pagina e tente novamente.' /></div>
            <p className='text-primary-100 font-medium'>Voucher criado com sucesso! Guarde o codigo abaixo, finalize o pagamento clicando no botão abaixo e volte ao site para utiliza-lo:</p>
            <h2 className='text-7xl font-bold text-center text-primary-50'>{voucher.code}</h2>
            <Button onClick={checkPaymentStatus} className='bg-positive-green rounded-xl text-center h-14 text-xl w-full flex justify-center items-center font-medium text-primary-50'>
              <p className='translate-y-[-2px]'>Finalizar pagamento</p>
            </Button>
            <AlreadyPayedButton />
          </div>
        )}
      </div>
    </motion.div>
  )
}
