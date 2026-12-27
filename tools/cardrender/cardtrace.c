// Monte Carlo light transport of the calibration card (a wall of filaments), traced from the camera side.
// Build: gcc -O3 -march=native -fopenmp cardtrace.c -o cardtrace -lm
// Run:   cardtrace SCENE TEXEL_U TEXEL_V PATHS PITCH_DEG CONE_DEG RIB_DEG SEED OUT [face|top] [SEAM]
// Card box [0,W] x [0,D] x [0,H]: x along the card, y into it, z up; the face is y = 0. A material is a
// rectangle in (x, z), constant through the depth. Isotropic scattering, index 1.459. The card stands on a
// black foot (a block, its top at z = 0) on a white paper sheet at z = -1.5, x -600..700, y +-600 mm.
// Output: per texel and channel the mean weight that leaves into each of EL x AZ bins of the upper sky (bins of
// equal sin(elevation) and azimuth), so a distant light is a weighted sum of bins; then the same for the first
// reflection off the face (one channel: Fresnel has no colour here). Scene type "slab": prints R per channel.
#include <math.h>
#include <omp.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define EL 5
#define AZ 12
#define NMAT 32
#define NBOX 64
static const double N = 1.459;
typedef struct {
  uint64_t s[2];
} Rng;
static inline uint64_t rotl(uint64_t x, int k) {
  return (x << k) | (x >> (64 - k));
}
static inline double rnd(Rng* r) {
  uint64_t a = r->s[0], b = r->s[1], q = a + b;
  b ^= a;
  r->s[0] = rotl(a, 24) ^ b ^ (b << 16);
  r->s[1] = rotl(b, 37);
  return (q >> 11) * 0x1.0p-53;
}
static uint64_t splitmix(uint64_t* x) {
  uint64_t z = (*x += 0x9e3779b97f4a7c15ull);
  z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ull;
  z = (z ^ (z >> 27)) * 0x94d049bb133111ebull;
  return z ^ (z >> 31);
}
static double fresnel(double ci, double n1, double n2, double* ct) {
  double s = n1 / n2 * sqrt(fmax(0, 1 - ci * ci));
  if (s >= 1) {
    *ct = 0;
    return 1;
  }
  *ct = sqrt(1 - s * s);
  double a = (n1 * ci - n2 * *ct) / (n1 * ci + n2 * *ct), b = (n2 * ci - n1 * *ct) / (n2 * ci + n1 * *ct);
  return .5 * (a * a + b * b);
}
static double W, H, D;
static int nbox, nmat, slab;
static struct {
  double x0, x1, z0, z1;
  int m;
} box[NBOX];
static double mut[NMAT][3], alb[NMAT][3], majorant[3];
static const double footF = 4, footB = 4, footS = 2, footT = 1.5, rFoot = .03, rPaper = .8, paper = 600;
// Seams: the planes where two boxes of different material touch. A printed seam is not a perfect join; with
// probability `seam` light that reaches one is mirrored back (0 = none, the case checked against Mitsuba).
static double seam = 0, xwall[2 * NBOX], zwall[2 * NBOX];
static int nx_wall, nz_wall;
static void addWall(double* list, int* n, double v, double end) {
  if (v <= 1e-9 || v >= end - 1e-9)
    return;
  for (int i = 0; i < *n; i++)
    if (fabs(list[i] - v) < 1e-9)
      return;
  list[(*n)++] = v;
}
static int matAt(double x, double z) {
  for (int i = 0; i < nbox; i++)
    if (x >= box[i].x0 && x < box[i].x1 && z >= box[i].z0 && z < box[i].z1)
      return box[i].m;
  return box[nbox - 1].m;
}
static int skyBin(const double* d) {
  int i = (int)(EL * fmin(1, fmax(0, d[2])));
  if (i >= EL)
    i = EL - 1;
  double a = atan2(d[0], -d[1]);
  if (a < 0)
    a += 2 * M_PI;
  int j = (int)(AZ * a / (2 * M_PI));
  if (j >= AZ)
    j = AZ - 1;
  return i * AZ + j;
}
static void lambert(Rng* r, double* d) {
  double u = rnd(r), p = 2 * M_PI * rnd(r);
  d[2] = sqrt(1 - u);
  d[0] = sqrt(u) * cos(p);
  d[1] = sqrt(u) * sin(p);
}
// Flight outside the card: 1 = it enters the card again (p on the surface), 0 = gone (*bin, or -1 for lost).
static int outside(Rng* r, double* p, double* d, double* w, int* bin) {
  const double lo[3] = {0, 0, 0}, hi[3] = {W, D, H};
  for (int g = 0; g < 50; g++) {
    double t0 = 0, t1 = 1e9;
    int hit = 1;
    for (int k = 0; k < 3; k++) {
      if (fabs(d[k]) < 1e-12) {
        if (p[k] < lo[k] || p[k] > hi[k])
          hit = 0;
        continue;
      }
      double a = (lo[k] - p[k]) / d[k], c = (hi[k] - p[k]) / d[k];
      if (a > c) {
        double q = a;
        a = c;
        c = q;
      }
      if (a > t0)
        t0 = a;
      if (c < t1)
        t1 = c;
    }
    if (!(t1 > t0 && t0 > 1e-7))
      hit = 0;
    double tc = hit ? t0 : 1e9;
    if (slab) {
      if (hit) {
        for (int k = 0; k < 3; k++)
          p[k] += d[k] * tc;
        return 1;
      }
      *bin = d[1] < 0 ? 0 : -1;
      return 0;
    }
    // the foot is a solid block on the paper: its top reflects, its sides are black
    const double flo[3] = {-footS, -footF, -footT}, fhi[3] = {W + footS, D + footB, 0};
    double f0 = 0, f1 = 1e9, tf = 1e9, tp = 1e9;
    int face = -1, miss = 0;
    for (int k = 0; k < 3; k++) {
      if (fabs(d[k]) < 1e-12) {
        if (p[k] < flo[k] || p[k] > fhi[k])
          miss = 1;
        continue;
      }
      double a = (flo[k] - p[k]) / d[k], c = (fhi[k] - p[k]) / d[k];
      if (a > c) {
        double q = a;
        a = c;
        c = q;
      }
      if (a > f0) {
        f0 = a;
        face = k;
      }
      if (c < f1)
        f1 = c;
    }
    if (!miss && f1 > f0 && f0 > 1e-9 && face >= 0)
      tf = f0;
    if (d[2] < 0) {
      tp = (-footT - p[2]) / d[2];
      if (tp <= 1e-9)
        tp = 1e-9;
      double x = p[0] + tp * d[0], y = p[1] + tp * d[1]; // the sheet ends: beyond it, nothing
      if (x < -paper || x > paper + 100 || fabs(y) > paper)
        tp = 2e9;
    }
    if (tc < tf && tc < tp) {
      for (int k = 0; k < 3; k++)
        p[k] += d[k] * tc;
      return 1;
    }
    if (tf < tp && !(face == 2 && d[2] < 0))
      break; // a side of the foot block
    if (d[2] >= 0) {
      *bin = skyBin(d);
      return 0;
    }
    if (tf >= 1e9 && tp >= 1e9)
      break;
    double t = tf < tp ? tf : tp;
    for (int k = 0; k < 3; k++)
      p[k] += d[k] * t;
    *w *= tf < tp ? rFoot : rPaper;
    if (*w < 1e-4)
      break;
    p[2] += 1e-7;
    lambert(r, d);
  }
  *bin = -1;
  return 0;
}
// From a point on the card surface, going in. Returns the sky bin reached (weight in *wo), or -1.
static int trace(Rng* r, double* p, double* d, double w, int c, double* wo) {
  const double lo[3] = {0, 0, 0}, hi[3] = {W, D, H};
  for (int guard = 0; guard < 200; guard++) {
    double g[6] = {fabs(p[0]),     fabs(W - p[0]), fabs(p[1]),
                   fabs(D - p[1]), fabs(p[2]),     fabs(H - p[2])};
    int f = 0;
    for (int i = 1; i < 6; i++)
      if (g[i] < g[f])
        f = i;
    int axis = f / 2;
    double sgn = (f & 1) ? 1 : -1; // outward normal
    double ci = -d[axis] * sgn, ct;
    if (ci <= 0)
      return -1;
    double F = fresnel(ci, 1, N, &ct);
    if (rnd(r) < F) {
      if (!slab && guard == 0)
        return -1; // the first reflection is counted apart
      d[axis] = -d[axis];
    } else {
      for (int k = 0; k < 3; k++)
        d[k] /= N;
      d[axis] = -sgn * ct;
      int out = 0;
      while (!out) {
        double s = -log(1 - rnd(r)) / majorant[c]; // Woodcock tracking
        double tb = 1e9;
        int fb = 0;
        for (int k = 0; k < 3; k++)
          if (fabs(d[k]) > 1e-14) {
            double t = ((d[k] > 0 ? hi[k] : lo[k]) - p[k]) / d[k];
            if (t < tb) {
              tb = t;
              fb = 2 * k + (d[k] > 0);
            }
          }
        if (seam > 0) {
          double tw = 1e9;
          int wa = 0;
          for (int a = 0; a <= 2; a += 2) {
            if (fabs(d[a]) < 1e-14)
              continue;
            const double* list = a ? zwall : xwall;
            for (int i = 0, n = a ? nz_wall : nx_wall; i < n; i++) {
              double t = (list[i] - p[a]) / d[a];
              if (t > 1e-7 && t < tw) {
                tw = t;
                wa = a;
              }
            }
          }
          if (tw < s && tw < tb) {
            for (int k = 0; k < 3; k++)
              p[k] += d[k] * tw;
            double q[3] = {p[0], p[1], p[2]}, b[3] = {p[0], p[1], p[2]};
            q[wa] += d[wa] > 0 ? 1e-6 : -1e-6;
            b[wa] -= d[wa] > 0 ? 1e-6 : -1e-6;
            if (matAt(q[0], q[2]) != matAt(b[0], b[2]) && rnd(r) < seam)
              d[wa] = -d[wa];
            p[wa] += d[wa] > 0 ? 1e-6 : -1e-6;
            continue;
          }
        }
        if (s < tb) {
          for (int k = 0; k < 3; k++)
            p[k] += d[k] * s;
          int m = matAt(p[0], p[2]);
          if (rnd(r) * majorant[c] < mut[m][c]) {
            w *= alb[m][c];
            if (w < .05) {
              if (rnd(r) < w / .1)
                w = .1;
              else
                return -1;
            }
            double z = 2 * rnd(r) - 1, q = sqrt(1 - z * z), h = 2 * M_PI * rnd(r);
            d[0] = q * cos(h);
            d[1] = q * sin(h);
            d[2] = z;
          }
        } else {
          for (int k = 0; k < 3; k++)
            p[k] += d[k] * tb;
          int a = fb / 2;
          p[a] = (fb & 1) ? hi[a] : 0;
          double c0 = fabs(d[a]), c1, Fi = fresnel(c0, N, 1, &c1);
          if (!slab && a == 2 && !(fb & 1))
            return -1; // the bottom face sits on the black foot
          if (rnd(r) < Fi)
            d[a] = -d[a];
          else {
            for (int k = 0; k < 3; k++)
              d[k] *= N;
            d[a] = ((fb & 1) ? 1 : -1) * c1;
            out = 1;
          }
        }
      }
    }
    int bin;
    if (!outside(r, p, d, &w, &bin)) {
      *wo = w;
      return bin;
    }
  }
  return -1;
}
int main(int ac, char** av) {
  if (ac < 10)
    return fprintf(stderr, "usage: see the header\n"), 2;
  FILE* f = fopen(av[1], "r");
  if (!f || fscanf(f, "%lf %lf %lf %d %d %d", &W, &H, &D, &slab, &nbox, &nmat) != 6 || nbox > NBOX || nmat > NMAT)
    return 1;
  for (int i = 0; i < nbox; i++)
    if (fscanf(f, "%lf %lf %lf %lf %d", &box[i].x0, &box[i].x1, &box[i].z0, &box[i].z1, &box[i].m) != 5)
      return 1;
  for (int i = 0; i < nmat; i++) {
    if (fscanf(f, "%lf %lf %lf %lf %lf %lf", &mut[i][0], &mut[i][1], &mut[i][2], &alb[i][0], &alb[i][1], &alb[i][2]) != 6)
      return 1;
    for (int c = 0; c < 3; c++)
      if (mut[i][c] > majorant[c])
        majorant[c] = mut[i][c];
  }
  fclose(f);
  seam = ac > 11 ? atof(av[11]) : 0;
  for (int i = 0; i < nbox; i++) {
    addWall(xwall, &nx_wall, box[i].x0, W);
    addWall(xwall, &nx_wall, box[i].x1, W);
    addWall(zwall, &nz_wall, box[i].z0, H);
    addWall(zwall, &nz_wall, box[i].z1, H);
  }
  double tu = atof(av[2]), tv = atof(av[3]);
  long np = atol(av[4]);
  double pitch = atof(av[5]) * M_PI / 180, cone = atof(av[6]) * M_PI / 180, rib = atof(av[7]) * M_PI / 180;
  uint64_t seed = strtoull(av[8], 0, 10);
  int top = ac > 10 && !strcmp(av[10], "top");
  int nx = slab ? 1 : (int)round(W / tu), nz = slab ? 1 : (int)round((top ? D : H) / tv), K = EL * AZ;
  float* o = calloc((size_t)nx * nz * 3 * K, 4), *sp = calloc((size_t)nx * nz * K, 4);
  double s1 = 0, s2 = 0, r3[3] = {0, 0, 0}, t = omp_get_wtime();
#pragma omp parallel for collapse(2) schedule(dynamic, 16) reduction(+ : s1, s2, r3[:3])
  for (int iz = 0; iz < nz; iz++)
    for (int ix = 0; ix < nx; ix++) {
      uint64_t q = seed * 1000003ull + (uint64_t)iz * nx + ix + (top ? 1ull << 40 : 0);
      Rng r = {{splitmix(&q), splitmix(&q)}};
      size_t at = (size_t)iz * nx + ix;
      for (int c = 0; c < 3; c++)
        for (long i = 0; i < np; i++) {
          double x = slab ? W / 2 : (ix + rnd(&r)) * tu;
          // rows: face from the top down; top face from the back to the front edge
          double p[3] = {x, 0, slab ? H / 2 : H - (iz + rnd(&r)) * tv};
          if (top)
            p[2] = H, p[1] = D - (iz + rnd(&r)) * tv;
          double u = rnd(&r), ph = 2 * M_PI * rnd(&r), cz = 1 - u * (1 - cos(cone)), sz = sqrt(1 - cz * cz);
          double a = sz * cos(ph), b = sz * sin(ph); // about the view axis
          double d[3] = {a, cz * cos(pitch) + b * sin(pitch), -cz * sin(pitch) + b * cos(pitch)}, w = 1, wo = 0;
          if (c == 0 && !slab && !top) { // first reflection off a normal tilted about x
            double al = rib * (2 * rnd(&r) - 1), n[3] = {0, -cos(al), sin(al)}, ci = -(d[1] * n[1] + d[2] * n[2]), ct;
            if (ci > 0) {
              double ww = fresnel(ci, 1, N, &ct), e[3] = {d[0], d[1] + 2 * ci * n[1], d[2] + 2 * ci * n[2]}, pp[3] = {p[0], -1e-6, p[2]};
              int bb;
              if (e[1] < 0 && !outside(&r, pp, e, &ww, &bb) && bb >= 0)
                sp[at * K + bb] += ww / np;
            }
          }
          int bin = trace(&r, p, d, w, c, &wo);
          if (bin >= 0) {
            o[(at * 3 + c) * K + bin] += wo / np;
            s1 += wo;
            s2 += wo * wo;
            r3[c] += wo;
          }
        }
    }
  double n = (double)nx * nz * 3 * np;
  fprintf(stderr, "%d x %d texels, %.3g paths, %.1f s\n", nx, nz, n, omp_get_wtime() - t);
  if (slab) {
    for (int c = 0; c < 3; c++)
      printf("%.6f ", r3[c] / np);
    printf("\n");
    return 0;
  }
  f = fopen(av[9], "wb");
  int h[4] = {nz, nx, EL, AZ};
  fwrite(h, 4, 4, f);
  fwrite(o, 4, (size_t)nx * nz * 3 * K, f);
  fwrite(sp, 4, (size_t)nx * nz * K, f);
  return fclose(f) != 0;
}
