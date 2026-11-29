(ns sidekick.util.env-test
  (:require [clojure.test :refer [deftest is]]
            [sidekick.util.env :as env]))

;; SidekickDB: this namespace used to translate old variable names. Only the
;; plain lookup is left, so an alias added back here fails this test.
(deftest only-a-plain-lookup
  (is (= #{'getenv} (set (keys (ns-interns 'sidekick.util.env)))))
  (is (some? (System/getenv "PATH")))
  (is (= (System/getenv "PATH") (env/getenv "PATH"))))
