declare module '@diffusionstudio/piper-wasm/build/piper_phonemize.js' {
  interface PiperPhonemizeOptions {
    print?: (line: string) => void
    printErr?: (line: string) => void
    locateFile?: (file: string) => string
  }
  const createPiperPhonemize: (options: PiperPhonemizeOptions) => Promise<{ callMain: (args: string[]) => void }>
  export default createPiperPhonemize
}
