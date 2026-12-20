/** Recover edge colour from nearby opaque hair/fabric. Coverage is never changed. */
export function despillMagentaEdges(data: Uint8ClampedArray, width: number, height: number) {
  const count = width * height, radius = Math.max(3, Math.min(16, Math.round(Math.min(width,height)/48)));
  const distance = new Uint8Array(count).fill(255), queue = new Int32Array(count);
  let head = 0, tail = 0;
  for (let p = 0; p < count; p++) if (data[p*4+3] <= 4) { distance[p] = 0; queue[tail++] = p; }
  const add = (p: number, next: number) => {
    if (p >= 0 && p < count && distance[p] > next) { distance[p] = next; queue[tail++] = p; }
  };
  while (head < tail) {
    const p = queue[head++], next = distance[p] + 1;
    if (next > radius) continue;
    if (p % width) add(p-1,next);
    if (p % width < width-1) add(p+1,next);
    add(p-width,next); add(p+width,next);
  }
  const original = new Uint8ClampedArray(data);
  const pink = (i: number) => Math.min(original[i],original[i+2])-original[i+1] > 16 && original[i] > original[i+1]*1.3 && original[i+2] > original[i+1]*1.15;
  const directions = [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]];
  for (let p = 0; p < count; p++) {
    const i = p*4;
    if (!data[i+3] || distance[p] > radius || !pink(i)) continue;
    const x = p%width, y = Math.floor(p/width);
    let neighbour = -1;
    for (let step = 1; step <= 32 && neighbour < 0; step++) {
      for (const [dx,dy] of directions) {
        const nx=x+dx*step, ny=y+dy*step;
        if (nx<0 || nx>=width || ny<0 || ny>=height) continue;
        const j=(ny*width+nx)*4;
        if (original[j+3]>=240 && !pink(j)) { neighbour=j; break; }
      }
    }
    // A genuinely magenta garment has no nearby neutral foreground to borrow.
    if (neighbour<0) continue;
    const luminance = (j: number) => original[j]*.2126+original[j+1]*.7152+original[j+2]*.0722;
    const scale = Math.max(.5,Math.min(2,luminance(i)/Math.max(1,luminance(neighbour))));
    const strength = Math.min(1,(Math.min(original[i],original[i+2])-original[i+1]-12)/24);
    for (let channel=0; channel<3; channel++) data[i+channel] = Math.round(original[i+channel]*(1-strength)+Math.min(255,original[neighbour+channel]*scale)*strength);
  }
}
