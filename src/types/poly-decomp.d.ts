declare module 'poly-decomp' {
  const decomp: {
    makeCCW: (vertices: Array<{ x: number; y: number } | [number, number]>) => void;
    removeCollinearPoints: (
      vertices: Array<{ x: number; y: number } | [number, number]>,
      threshold: number,
    ) => void;
    quickDecomp: (
      vertices: Array<{ x: number; y: number } | [number, number]>,
    ) => Array<Array<{ x: number; y: number } | [number, number]>>;
    isSimple: (vertices: Array<{ x: number; y: number } | [number, number]>) => boolean;
  };
  export default decomp;
}
