/**
 * O Chromium só toca HEVC quando a placa de vídeo decodifica (varia de computador para computador). Se mesmo assim
 * a imagem não vier (0×0), o player volta a oferecer a conversão.
 */
export const canPlayHevc = (): boolean => typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L93.B0"')
