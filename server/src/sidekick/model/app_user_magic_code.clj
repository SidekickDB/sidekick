(ns sidekick.model.app-user-magic-code
  (:require
   [sidekick.jdbc.aurora :as aurora]
   [sidekick.model.app :as app-model]
   [sidekick.model.app-user :as app-user-model]
   [sidekick.model.sidekick-user :as sidekick-user-model]
   [sidekick.system-catalog-ops :refer [update-op]]
   [sidekick.util.crypt :as crypt-util]
   [sidekick.util.exception :as ex]
   [sidekick.util.string :refer [rand-num-str]])
  (:import
   (java.util Date UUID)))

(def etype "$magicCodes")

(defn rand-code []
  (rand-num-str 6))

(defn expired? [app-id magic-code]
  (when magic-code
    (let [created-at ^Date (:created_at magic-code)
          ttl-ms (* 1000 60 (app-model/get-magic-code-expiry-minutes {:id app-id}))]
      (< (+ (.getTime created-at) ttl-ms) (System/currentTimeMillis)))))

(defn create!
  ([params]
   (create! (aurora/conn-pool :write) params))
  ([conn {:keys [app-id email id code]}]
   (let [id   (or id (random-uuid))
         code (or code (rand-code))]
     (update-op
      conn
      {:app-id app-id
       :etype etype}
      (fn [{:keys [transact! get-entity]}]
        (transact! [{:id       id
                     :etype    etype
                     :codeHash (-> code
                                   crypt-util/str->sha256
                                   crypt-util/bytes->hex-string)
                     :email    email}])
        (assoc (get-entity id)
               :code code))))))

(defn consume!
  ([params]
   (consume! (aurora/conn-pool :write) params))
  ([conn {:keys [email code app-id] :as params}]
   (update-op
    conn
    {:app-id app-id
     :etype etype}
    (fn [{:keys [get-entity-where delete-entity!]}]
      (let [code-hash (-> code
                          crypt-util/str->sha256
                          crypt-util/bytes->hex-string)
            {code-id :id} (get-entity-where
                           {:codeHash code-hash
                            :email    email})]
        (ex/assert-record! code-id :app-user-magic-code {:args [params]})
        (let [code (delete-entity! code-id)]
          (ex/assert-record! code :app-user-magic-code {:args [params]})
          (when (expired? app-id code)
            (ex/throw-expiration-err! :app-user-magic-code {:args [params]}))
          code))))))

(comment
  (def sidekick-user (sidekick-user-model/get-by-email
                     {:email "stopa@instantdb.com"}))
  (def app (first (app-model/get-all-for-user {:user-id (:id sidekick-user)})))
  (def runtime-user (app-user-model/get-by-email {:app-id (:id app)
                                                  :email "stopa@instantdb.com"}))

  (def m (create! {:id (UUID/randomUUID)
                   :code (rand-code)
                   :user-id (:id runtime-user)}))

  (consume! {:email "stopa@instantdb.com"
             :app-id (:id app)
             :code (:code m)}))
