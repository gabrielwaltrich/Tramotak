import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { errorMessage } from '../../lib/api'
import { writePref } from '../../storage'
import { lastAttachmentPage } from '../pdf/PdfAttachmentDialog'
import { PdfReader } from '../pdf/PdfReader'
import { useToast } from '../Toast'

/** PDF para ler enquanto o áudio toca (ex.: o texto de uma lição de idioma). */
export function AudioPdfPanel({ lessonId }: { lessonId: number }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const queryKey = ['audio-pdf', lessonId]
  const data = useQuery({ queryKey, queryFn: () => window.api.lessons.audioPdf(lessonId), staleTime: 0 })
  const choose = useMutation({
    mutationFn: (relPath: string | null) => window.api.lessons.setAudioPdf(lessonId, relPath),
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
    onError: (error) => toast(errorMessage(error), 'error')
  })

  if (!data.data) return null
  const { options, selected } = data.data
  const pdf = options.find((o) => o.relPath === selected)
  return (
    <section className="mt-3">
      {options.length === 0 ? (
        <p className="text-sm text-muted">Para ver um PDF ao lado do áudio, coloque-o na pasta do curso e use “Revalidar pasta”.</p>
      ) : (
        <label className="flex items-center gap-2 text-sm text-muted">
          PDF para acompanhar
          <select
            value={selected ?? ''}
            onChange={(e) => choose.mutate(e.target.value || null)}
            className="min-w-0 max-w-md flex-1 rounded-md border border-border bg-surface px-2 py-1.5 text-text"
          >
            <option value="">Nenhum</option>
            {options.map((o) => (
              <option key={o.relPath} value={o.relPath}>
                {o.relPath}
              </option>
            ))}
          </select>
        </label>
      )}
      {pdf && (
        <div className="mt-2">
          <PdfReader
            key={pdf.relPath}
            url={pdf.url}
            pdfRef={{ lessonId: pdf.lessonId, assetPath: pdf.assetPath }}
            initialPage={lastAttachmentPage(pdf.lessonId, pdf.relPath)}
            onPageChange={(p) => writePref(`tramotak.pdf.page.${pdf.lessonId}.${pdf.relPath}`, String(p))}
            className="h-[70vh]"
          />
        </div>
      )}
    </section>
  )
}
