(ns sidekick.old-env-names
  "SidekickDB: names, at startup, the environment variables that still carry
   the prefix from before the rename to SIDEKICK_*. They are not read; this
   only logs their names, never their values. Temporary: delete this file, its
   test and the call in core.clj once deployments run with only SIDEKICK_*
   names."
  (:require [clojure.string :as string]
            [clojure.tools.logging :as log]))

;; SidekickDB: spelled in two parts so that the rename (ENV_RULE in
;; scripts/upstream/rename.mjs) leaves it alone.
(def ^:private old-prefix (str "INSTANT" "_"))

(def ^:private framework-prefixes
  ["" "NEXT_PUBLIC_" "VITE_" "EXPO_PUBLIC_" "PUBLIC_" "NUXT_PUBLIC_" "BUN_PUBLIC_"])

(defn renamed
  "The SIDEKICK_ name for an old variable name, or nil when it is not one."
  [var-name]
  (some (fn [prefix]
          (let [old (str prefix old-prefix)]
            (when (and (string/starts-with? var-name old)
                       (< (count old) (count var-name)))
              (str prefix "SIDEKICK_" (subs var-name (count old))))))
        framework-prefixes))

(defn warnings
  "One line for each old name among the keys of `env`."
  [env]
  (for [var-name (sort (keys env))
        :let [new-name (renamed var-name)]
        :when new-name]
    (str var-name " is set but ignored; rename it to " new-name)))

(defn warn!
  "Logs each line of `warnings` at WARN, for the process environment by
   default. Never throws."
  ([] (warn! (System/getenv)))
  ([env]
   (try
     (doseq [line (warnings env)]
       (log/warn line))
     (catch Exception e
       (log/warn e "Could not check for old environment variable names")))))
