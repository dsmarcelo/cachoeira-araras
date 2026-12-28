'use client'
import { Button } from '@/components/ui/button'
import React from 'react'
import { deleteCookieVoucher } from '../lib'
import { FaArrowLeft } from 'react-icons/fa'
import { toast } from '@/components/ui/use-toast'
import { motion } from 'framer-motion'
import DeleteVoucherCookieBtn from './delete-voucher-cookie-btn'
import { RefreshCcw } from 'lucide-react'
import { getVoucherLookupErrorMessage, useVoucherPaymentRecovery } from '@/hooks/use-vouchers'

export default function VoucherCreatedCard(
  { code, phone, init_point, redirectToPayment, onClear, payment_success_url }:
    { code: string, phone: string, init_point: string, redirectToPayment: () => void, onClear: () => void, payment_success_url: string }) {

  const { refreshPayment } = useVoucherPaymentRecovery();

  async function handleClick(showToast = true) {
    await deleteCookieVoucher()
    onClear()
    if (showToast) {
      toast({
        title: 'Voucher deletado',
        description: 'Voucher deletado, por favor, tente novamente',
      })
    }
  }

  if (!init_point && !payment_success_url) {
    return (
      <motion.div
        className='p-4'
        initial={{ opacity: 0, x: 20 }}
        whileInView={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.3 }}
      >
        <div className='flex flex-col gap-6'>
          <p className='text-primary-100 font-medium'>Ocorreu um erro ao criar o voucher, por favor, volte e tente novamente</p>
          <Button onClick={() => handleClick(true)} className='mb-4 h-12 text-primary-50'>
            <FaArrowLeft className='mr-2 h-3 w-3' />
            <p>Voltar</p>
          </Button>
        </div>
      </motion.div>
    )
  }

  async function checkPaymentStatus() {
    try {
      const reconciliation = await refreshPayment({ code, phone });

      if (reconciliation.status === "paid" && reconciliation.successUrl) {
        location.href = reconciliation.successUrl;
        return;
      }

      if (reconciliation.syncWarning) {
        toast({ title: "Atualização indisponível", description: reconciliation.syncWarning });
        return;
      }
      if (!reconciliation.exists) return location.reload();
      redirectToPayment();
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
        {payment_success_url ? (
          <div className='p-4'>
            <p className='text-green-100 font-medium text-xl mb-4'>Já recebemos seu pagamento, clique no botão abaixo para visualizar o voucher:</p>
            <Button className='bg-positive-green h-14 text-xl w-full' onClick={() => window.open(payment_success_url)}>Visualizar voucher</Button>
          </div>) : (
          <div className='flex flex-col gap-6'>
            <div className='w-12'><DeleteVoucherCookieBtn label='Voltar' refresh={true} message='Se você já pagou e ainda não está vendo o botão para visualizar o voucher, atualize a pagina e tente novamente.' /></div>
            <p className='text-primary-100 font-medium'>Voucher criado com sucesso! Guarde o codigo abaixo, finalize o pagamento clicando no botão abaixo e volte ao site para utiliza-lo:</p>
            <h2 className='text-7xl font-bold text-center text-primary-50'>{code}</h2>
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
