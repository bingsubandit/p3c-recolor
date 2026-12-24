#include <math.h>
#include <stdint.h>
#define CONE 19.47
typedef struct {
  uint32_t s0, s1, s2, s3;
} R;
static void reseed(R* r, uint32_t seed) {
  uint32_t x = seed;
  uint32_t v[4];
  for (int i = 0; i < 4; i++) {
    x = x + 0x9e3779b9u;
    uint32_t z = x ^ (x >> 16);
    z = z * 0x21f0aaadu;
    z ^= z >> 15;
    z = z * 0x735a2d97u;
    v[i] = z ^ (z >> 15);
  }
  r->s0 = v[0];
  r->s1 = v[1];
  r->s2 = v[2];
  r->s3 = v[3];
  if ((r->s0 | r->s1 | r->s2 | r->s3) == 0)
    r->s0 = 1;
}
static inline double rnd(R* r) {
  uint32_t s1 = r->s1;
  uint32_t m = s1 * 5u;
  m = (m << 7) | (m >> 25);
  uint32_t res = m * 9u;
  uint32_t t = s1 << 9;
  r->s2 ^= r->s0;
  r->s3 ^= s1;
  r->s1 ^= r->s2;
  r->s0 ^= r->s3;
  r->s2 ^= t;
  r->s3 = (r->s3 << 11) | (r->s3 >> 21);
  return (double)res / 4294967296.0;
}
double reflect(const int* fil, const double* zend, int nf, double P, double D, const double* mut, const double* alb, double rback, int n, uint32_t seed, double ri, double theta) {
  double COSC = cos(CONE * M_PI / 180);
  R rng;
  reseed(&rng, seed);
  double w = theta < 89.999 ? P / tan(theta * M_PI / 180) : 0.0;
  double L = sqrt(P * P + w * w);
  double nx = -P / L, nz = w / L, tx = w / L, tz = P / L;
  double mumax = 60.0;
  for (int k = 0; k < nf; k++)
    if (mut[fil[k]] > mumax)
      mumax = mut[fil[k]];
  int lastFil = fil[nf - 1];
  double TWO_PI = 2 * M_PI;
  double tot = 0;
  uint32_t base = (uint32_t)(rnd(&rng) * 4294967296.0);
  for (int it = 0; it < n; it++) {
    reseed(&rng, base + (uint32_t)(it + 1) * 0x9e3779b1u);
    double s0 = (rnd(&rng) - 0.5) * 200 * L;
    double x = tx * s0 + nx * 1e-4;
    double z = P + tz * s0 + nz * 1e-4;
    double u1 = rnd(&rng), u2 = rnd(&rng);
    double a = sqrt(u1);
    double b = sqrt(1 - u1) * cos(TWO_PI * u2);
    double ux = -a * nx + b * tx, uz = -a * nz + b * tz;
    double wt = 1.0;
    int inside = 0;
    for (int step = 0; step < 200000; step++) {
      double s = -log(1.0 - rnd(&rng)) / mumax;
      double x1 = x + ux * s, z1 = z + uz * s;
      double j = floor(z1 / P);
      int in1 = x1 >= j * w;
      if (!in1) {
        if (inside) {
          double j0 = floor(z / P);
          if (rnd(&rng) < ri) {
            if (z1 >= (j0 + 1) * P && x1 >= j0 * w)
              uz = -uz;
            else
              ux = -ux;
            continue;
          }
          inside = 0;
        }
        x = x1;
        z = z1;
        double h = x * nx + (z - P) * nz;
        if (h > 0 && ux * nx + uz * nz > 0) {
          if (ux * nx + uz * nz > COSC)
            tot += wt;
          break;
        }
        continue;
      }
      inside = 1;
      x = x1;
      z = z1;
      double d = x - j * w;
      int f;
      if (d > D) {
        if (rnd(&rng) < rback) {
          x = 2 * (j * w + D) - x;
          ux = -ux;
          continue;
        }
        break;
      } else {
        double zz = z - j * P;
        f = lastFil;
        for (int k = 0; k < nf; k++) {
          if (zz < zend[k]) {
            f = fil[k];
            break;
          }
        }
      }
      if (rnd(&rng) * mumax > mut[f])
        continue;
      wt *= alb[f];
      if (wt < 1e-4)
        break;
      double cz = 2 * rnd(&rng) - 1;
      double ph = TWO_PI * rnd(&rng);
      double sz = sqrt(1 - cz * cz);
      ux = cz;
      uz = sz * cos(ph);
    }
  }
  return tot / n / (1 - COSC * COSC);
}
/* batch: job i uses fil[off[i]..off[i]+nf[i]], zend same, mut/alb per job (nmat entries each, offset i*nmat) */
void batch(int nj, const int* off, const int* nfs, const int* fil, const double* zend, const double* P, int nmat, const double* mut, const double* alb,
 double D, double rback, int n, const uint32_t* seed, double ri, double theta, double* out) {
#pragma omp parallel for schedule(dynamic,1)
  for (int i = 0; i < nj; i++)
    out[i] = reflect(fil + off[i], zend + off[i], nfs[i], P[i], D, mut + i * nmat, alb + i * nmat, rback, n, seed[i], ri, theta);
}
