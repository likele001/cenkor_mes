fn main() {
    // 让 cargo 感知构建期注入的服务端地址变化。
    // option_env! 是编译期展开的，但 rustc 不会因为环境变量变了就重编，
    // 没有这一行，改了地址却不 clean 就会打出带旧地址的包。
    println!("cargo:rerun-if-env-changed=CENKOR_MES_SERVER");
    tauri_build::build()
}
