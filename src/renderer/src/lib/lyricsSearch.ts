/** Busca da música no letras.mus.br, pelo nome da aula. Abre no navegador, só quando a pessoa clica. */
export const lyricsSearchUrl = (title: string) => `https://www.letras.mus.br/?q=${encodeURIComponent(title.replace(/[-_]+/g, ' '))}`
