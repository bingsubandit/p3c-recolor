cd /tmp/claude-0/s/258095967343/scratchpad/gpu/app
for o in "T:pinTop" "T:wedgeK" "skinK solo +tail"; do
 ONLY="$o" REPS=32 PHOTONS=250000 LOG=/tmp/claude-0/s/258095967343/scratchpad/xrep.log npx vitest run -c sims/vitest.sims.config.ts sims/gpu_equiv_xrep.sim.ts > ../xrep.out 2>&1
done
echo DONE >> /tmp/claude-0/s/258095967343/scratchpad/xrep.log
