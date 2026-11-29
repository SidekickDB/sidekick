(ns sidekick.flags-impl-test
  (:require
   [clojure.test :refer [deftest is]]
   [sidekick.flags-impl :as flags-impl]))

(deftest refresh-ok-updates-the-query-results
  (let [q {:flags {}}
        results (atom {})
        handle (partial flags-impl/handle-msg results (constantly count))]
    (handle {:op :add-query-ok :q q :result [:a] :processed-tx-id 1})
    (is (= {:result 1 :tx-id 1} (get @results q)))
    (handle {:op :refresh-ok
             :processed-tx-id 2
             :computations [{:sideql-query q
                             :sideql-query-hash 0
                             :sideql-result [:a :b]}]})
    (is (= {:result 2 :tx-id 2} (get @results q)))))
