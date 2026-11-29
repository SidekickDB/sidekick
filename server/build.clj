(ns build
  (:require [clojure.tools.build.api :as b]))

(def class-dir "target/classes")
(def uber-file "target/sidekick-standalone.jar")

;; delay to defer side effects (artifact downloads)
(def basis (delay (b/create-basis {:project "deps.edn"})))

(defn compile-java [_]
  ;; First build the socketutil directory because sidekick.jdbc.socket-track
  ;; depends on it
  (b/javac {:src-dirs ["src/java/sidekick/socketutil"]
            :class-dir "target/classes"
            :basis @basis
            :javac-opts ["-proc:none"]})
  ;; Then build socket-track because sidekick.SocketWrapper depends on it
  (b/compile-clj {:basis @basis
                  :ns-compile '[sidekick.jdbc.socket-track]
                  :class-dir "target/classes"})
  ;; Now we can build the rest of the java files
  (b/javac {:src-dirs ["src/java"]
            :class-dir "target/classes"
            :basis @basis
            :javac-opts ["-proc:none"]}))

(defn dev [_]
  (compile-java nil)
  (b/process
   (b/java-command {:basis (b/create-basis {:project "deps.edn"
                                            :aliases [:dev]})
                    :main 'clojure.main
                    :main-args ["-m" "sidekick.core"]})))

(defn memory-meter [_]
  (compile-java nil)
  (b/process
   (b/java-command {:basis (b/create-basis {:project "deps.edn"
                                            :aliases [:dev :memory-meter]})
                    :main 'clojure.main
                    :main-args ["-m" "sidekick.core"]})))

(defn run [_]
  (compile-java nil)
  (b/process
   (b/java-command {:basis (b/create-basis {:project "deps.edn"})
                    :main 'clojure.main
                    :main-args ["-m" "sidekick.core"]})))

(defn clean [_]
  (b/delete {:path "target"}))

(defn uber [_]
  (clean nil)
  (compile-java nil)
  (b/copy-dir {:src-dirs ["src" "resources" "data"]
               :target-dir class-dir})
  (b/compile-clj {:basis @basis
                  :ns-compile '[sidekick.core]
                  :class-dir class-dir})
  (b/uber {:class-dir class-dir
           :uber-file uber-file
           :basis @basis
           :main 'sidekick.core
           :exclude [#"META-INF/license.*"]}))
