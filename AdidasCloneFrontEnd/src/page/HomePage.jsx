import React from "react";
import Banner from "../component/HomePageComponent/Banner/Banner";
import TravelEssentials from "../component/HomePageComponent/TravelEssentials";
import Featured from "../component/HomePageComponent/Featured";
import Spotlight from "../component/HomePageComponent/Spotlight";
import ShopThirdKits from "../component/HomePageComponent/ShopThirdKits";
import ShopByIcons from "../component/HomePageComponent/ShopByIcons";
import ShopBySport from "../component/HomePageComponent/ShopBySport";
import ShopBySports from "../component/HomePageComponent/ShopBySports";

const HomePage = () => {
  return (
    <div className="bg-white overflow-x-hidden">
      <Banner />
      <TravelEssentials />
      <Featured />
      <Spotlight />
      <ShopThirdKits />
      <ShopByIcons />
      <ShopBySport />
      <ShopBySports />
    </div>
  );
};

export default HomePage;
