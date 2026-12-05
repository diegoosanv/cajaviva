import { useCallback, useState } from 'react';

export function useWebNFC() {
  const isSupported = typeof window !== 'undefined' && 'NDEFReader' in window;
  const [status, setStatus] = useState('inactivo'); // inactivo | esperando_tag | grabado | error
  const [message, setMessage] = useState('');

  const writePaymentUrlToTag = useCallback(
    async (paymentUrl) => {
      if (!isSupported) {
        setStatus('error');
        setMessage(
          'Este navegador no incluye soporte Web NFC. Abre CajaViva en Chrome para Android para grabar stickers NFC de mostrador, o comparte el enlace directo.'
        );
        return false;
      }

      try {
        setStatus('esperando_tag');
        setMessage('Acerca ahora la etiqueta NFC (NTAG215) a la parte trasera de tu telefono Android...');
        const ndef = new window.NDEFReader();
        await ndef.write({
          records: [{ recordType: 'url', data: paymentUrl }]
        });
        setStatus('grabado');
        setMessage('Etiqueta NFC grabada con exito. Al acercar cualquier celular se abrira este cobro.');
        return true;
      } catch (err) {
        setStatus('error');
        if (err?.name === 'NotAllowedError') {
          setMessage('Permiso NFC denegado o NFC desactivado en los ajustes de Android.');
        } else {
          setMessage(err?.message || 'No fue posible escribir en la etiqueta NFC. Intenta acercarla de nuevo.');
        }
        return false;
      }
    },
    [isSupported]
  );

  const resetNfcState = useCallback(() => {
    setStatus('inactivo');
    setMessage('');
  }, []);

  return {
    isSupported,
    nfcStatus: status,
    nfcMessage: message,
    writePaymentUrlToTag,
    resetNfcState
  };
}
