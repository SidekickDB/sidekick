(ns sidekick.util.env
  "SidekickDB: reads environment variables. SidekickDB's own settings are read
   through `getenv`, so that tests can replace it with `with-redefs`.")

(defn getenv
  "System/getenv."
  [var-name]
  (System/getenv var-name))
